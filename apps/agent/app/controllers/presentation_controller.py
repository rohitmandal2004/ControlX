"""Presentation mode controller for PowerPoint and compatible presentation software."""
from __future__ import annotations

from typing import Any

from app.controllers.input_controller import InputController


class PresentationController:
    """Handles slideshow navigation, blank screens, fullscreen, and laser pointer positioning."""

    def __init__(self, input_ctrl: InputController) -> None:
        self.input_ctrl = input_ctrl
        self.laser_active = False
        self.laser_x = 0.5
        self.laser_y = 0.5

    def perform_action(self, action: str) -> dict[str, Any]:
        act = action.lower().strip()
        if act == "start":
            self.input_ctrl.press_key("f5")
        elif act == "start_current":
            self.input_ctrl.press_key("f5", modifiers=["shift"])
        elif act == "exit":
            self.input_ctrl.press_key("escape")
        elif act == "next":
            self.input_ctrl.press_key("right")
        elif act == "previous":
            self.input_ctrl.press_key("left")
        elif act == "black_screen":
            self.input_ctrl.press_key("b")
        elif act == "white_screen":
            self.input_ctrl.press_key("w")
        elif act == "fullscreen":
            self.input_ctrl.press_key("f11")
        else:
            raise ValueError(f"Unsupported presentation action: {action}")

        return {"action": act, "status": "ok"}

    def update_laser(
        self,
        x: float,
        y: float,
        active: bool,
        screen_width: int = 1920,
        screen_height: int = 1080,
        screen_left: int = 0,
        screen_top: int = 0,
    ) -> dict[str, Any]:
        nx = max(0.0, min(1.0, float(x)))
        ny = max(0.0, min(1.0, float(y)))
        self.laser_x = nx
        self.laser_y = ny
        self.laser_active = bool(active)

        if self.laser_active:
            px = int(round(screen_left + nx * max(1, screen_width - 1)))
            py = int(round(screen_top + ny * max(1, screen_height - 1)))
            self.input_ctrl.set_absolute_position(px, py)

        return {"active": self.laser_active, "x": nx, "y": ny}
