"""Network detection (LAN, Tailscale, WireGuard), mDNS advertisement, and UDP LAN discovery."""
from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import re
import socket
import uuid
from typing import Any, Callable

import psutil

logger = logging.getLogger("controlx.network")

TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")

VIRTUAL_ADAPTER_HINTS = (
    "vethernet",
    "wsl",
    "hyper-v",
    "docker",
    "virtualbox",
    "vbox",
    "vmware",
    "bluetooth",
    "loopback",
    "npcap",
    "teredo",
    "isatap",
)


def _detect_default_route_ip() -> str | None:
    """Ask the OS routing table for the primary outbound local IP without sending packets."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    return None


def classify_ip(ip_str: str) -> str:
    """Classify an IP address into local, tailscale, wireguard, or remote."""
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return "remote"
    if addr.is_loopback:
        return "local"
    if isinstance(addr, ipaddress.IPv4Address) and addr in TAILSCALE_NET:
        return "tailscale"
    if addr.is_private:
        return "local"
    return "remote"


def detect_network_interfaces() -> dict[str, Any]:
    """Inspect active network adapters to identify LAN, Tailscale, and WireGuard addresses."""
    physical_lan_ips: list[str] = []
    virtual_lan_ips: list[str] = []
    tailscale_ips: list[str] = []
    wireguard_ips: list[str] = []

    try:
        addrs = psutil.net_if_addrs()
        stats = psutil.net_if_stats()
    except Exception:
        return {
            "lan_ips": [],
            "tailscale_ips": [],
            "wireguard_ips": [],
            "primary_lan_ip": None,
            "primary_tailscale_ip": None,
            "primary_wireguard_ip": None,
            "remote_ready": False,
        }

    for iface_name, iface_addrs in addrs.items():
        if iface_name in stats and not stats[iface_name].isup:
            continue
        lower_name = iface_name.lower()
        is_virtual = any(hint in lower_name for hint in VIRTUAL_ADAPTER_HINTS)
        for snic in iface_addrs:
            if snic.family != socket.AF_INET:
                continue
            ip_str = snic.address
            try:
                ip_obj = ipaddress.ip_address(ip_str)
            except ValueError:
                continue
            if ip_obj.is_loopback or ip_obj.is_link_local:
                continue

            if "tailscale" in lower_name or ip_obj in TAILSCALE_NET:
                if ip_str not in tailscale_ips:
                    tailscale_ips.append(ip_str)
            elif "wg" in lower_name or "wireguard" in lower_name:
                if ip_str not in wireguard_ips:
                    wireguard_ips.append(ip_str)
            elif ip_obj.is_private:
                target_list = virtual_lan_ips if is_virtual else physical_lan_ips
                if ip_str not in target_list:
                    target_list.append(ip_str)

    # Prefer the OS default-route LAN IP first, then physical Wi-Fi/Ethernet, then virtual adapters
    lan_ips = physical_lan_ips + [ip for ip in virtual_lan_ips if ip not in physical_lan_ips]
    default_ip = _detect_default_route_ip()
    if default_ip:
        try:
            default_obj = ipaddress.ip_address(default_ip)
            if default_obj.is_private and default_obj not in TAILSCALE_NET:
                if default_ip in lan_ips:
                    lan_ips.remove(default_ip)
                lan_ips.insert(0, default_ip)
        except ValueError:
            pass

    # Detect primary physical MAC address for Wake-on-LAN
    primary_lan = lan_ips[0] if lan_ips else None
    primary_mac: str | None = None
    mac_re = re.compile(r"^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$")
    af_link = getattr(psutil, "AF_LINK", -1)
    for iface_name, iface_addrs in addrs.items():
        if iface_name in stats and not stats[iface_name].isup:
            continue
        lower_name = iface_name.lower()
        if any(hint in lower_name for hint in VIRTUAL_ADAPTER_HINTS):
            continue
        has_primary = any(snic.family == socket.AF_INET and snic.address == primary_lan for snic in iface_addrs)
        for snic in iface_addrs:
            if snic.family == af_link and snic.address and mac_re.match(snic.address):
                norm_mac = snic.address.replace("-", ":").upper()
                if norm_mac != "00:00:00:00:00:00":
                    if has_primary:
                        primary_mac = norm_mac
                        break
                    if primary_mac is None:
                        primary_mac = norm_mac
        if has_primary and primary_mac:
            break

    if primary_mac is None:
        node = uuid.getnode()
        if (node >> 40) % 2 == 0:
            primary_mac = ":".join(f"{(node >> shift) & 0xFF:02X}" for shift in range(40, -1, -8))

    return {
        "lan_ips": lan_ips,
        "tailscale_ips": tailscale_ips,
        "wireguard_ips": wireguard_ips,
        "primary_lan_ip": primary_lan,
        "primary_tailscale_ip": tailscale_ips[0] if tailscale_ips else None,
        "primary_wireguard_ip": wireguard_ips[0] if wireguard_ips else None,
        "mac_address": primary_mac,
        "remote_ready": bool(tailscale_ips or wireguard_ips),
    }


class UDPDiscoveryProtocol(asyncio.DatagramProtocol):
    """Responds to local LAN broadcast probes ('CONTROLX_DISCOVER') with agent connection info."""

    def __init__(
        self,
        hostname: str,
        port: int,
        extra_info_provider: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        self.hostname = hostname
        self.port = port
        self.extra_info_provider = extra_info_provider
        self.transport: asyncio.DatagramTransport | None = None

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self.transport = transport  # type: ignore[assignment]

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        if data.strip() == b"CONTROLX_DISCOVER" and self.transport:
            net = detect_network_interfaces()
            payload: dict[str, Any] = {
                "service": "controlx",
                "version": "1.0.0",
                "hostname": self.hostname,
                "port": self.port,
                "lan_ip": net["primary_lan_ip"],
                "lan_ips": net["lan_ips"],
                "tailscale_ip": net["primary_tailscale_ip"],
                "wireguard_ip": net["primary_wireguard_ip"],
            }
            if self.extra_info_provider is not None:
                try:
                    extra = self.extra_info_provider()
                    if isinstance(extra, dict):
                        payload.update(extra)
                except Exception:
                    pass
            reply = json.dumps(payload).encode("utf-8")
            self.transport.sendto(reply, addr)


class DiscoveryService:
    """Manages optional mDNS (Zeroconf) advertisement and UDP LAN discovery."""

    def __init__(
        self,
        hostname: str,
        port: int,
        discovery_port: int,
        enable_mdns: bool,
        enable_udp: bool,
        extra_info_provider: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        self.hostname = hostname
        self.port = port
        self.discovery_port = discovery_port
        self.enable_mdns = enable_mdns
        self.enable_udp = enable_udp
        self.extra_info_provider = extra_info_provider
        self._zeroconf: Any = None
        self._service_info: Any = None
        self._udp_transport: asyncio.DatagramTransport | None = None
        self.mdns_active = False
        self.udp_active = False

    async def start(self) -> None:
        if self.enable_udp:
            try:
                loop = asyncio.get_running_loop()
                transport, _ = await loop.create_datagram_endpoint(
                    lambda: UDPDiscoveryProtocol(
                        self.hostname,
                        self.port,
                        extra_info_provider=self.extra_info_provider,
                    ),
                    local_addr=("0.0.0.0", self.discovery_port),
                    allow_broadcast=True,
                )
                self._udp_transport = transport  # type: ignore[assignment]
                self.udp_active = True
                logger.info("UDP LAN discovery listening on port %d", self.discovery_port)
            except Exception as exc:
                logger.warning("UDP discovery disabled: %s", exc)

        if self.enable_mdns:
            try:
                from zeroconf import ServiceInfo
                from zeroconf.asyncio import AsyncZeroconf

                net = detect_network_interfaces()
                lan_ip = net["primary_lan_ip"] or "127.0.0.1"
                self._zeroconf = AsyncZeroconf()
                self._service_info = ServiceInfo(
                    type_="_controlx._tcp.local.",
                    name=f"{self.hostname}._controlx._tcp.local.",
                    addresses=[socket.inet_aton(lan_ip)],
                    port=self.port,
                    properties={
                        "version": "1.0.0",
                        "hostname": self.hostname,
                        "remote_ready": str(net["remote_ready"]).lower(),
                    },
                )
                await self._zeroconf.async_register_service(self._service_info)
                self.mdns_active = True
                logger.info("mDNS service registered at %s:%d", lan_ip, self.port)
            except Exception as exc:
                logger.warning("mDNS registration skipped: %s", exc)

    async def stop(self) -> None:
        if self._udp_transport:
            self._udp_transport.close()
            self._udp_transport = None
            self.udp_active = False
        if self._zeroconf and self._service_info:
            try:
                await self._zeroconf.async_unregister_service(self._service_info)
                await self._zeroconf.async_close()
            except Exception:
                pass
            self._zeroconf = None
            self._service_info = None
            self.mdns_active = False
