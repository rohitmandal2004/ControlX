import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clipboard,
  ClipboardPaste,
  Copy,
  Upload,
  FolderOpen,
  CheckCircle2,
  File as FileIcon,
  RefreshCw,
} from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import {
  fetchRecentFiles,
  openDropFolderOnLaptop,
  ReceivedFileItem,
  uploadFileToLaptop,
} from '../services/controlxClient';
import { useHaptics } from '../hooks/useHaptics';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SharePage: React.FC = () => {
  const { connectionConfig, connectionState, sendCommand, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [clipText, setClipText] = useState('');
  const [laptopClip, setLaptopClip] = useState<string | null>(null);
  const [clipStatus, setClipStatus] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadPct, setUploadPct] = useState(0);
  const [fileStatus, setFileStatus] = useState<string | null>(null);
  const [recentFiles, setRecentFiles] = useState<ReceivedFileItem[]>([]);
  const [dropFolder, setDropFolder] = useState<string>('');

  const loadRecent = useCallback(async () => {
    if (!connectionConfig || connectionState !== 'connected') return;
    try {
      const res = await fetchRecentFiles(connectionConfig);
      setRecentFiles(res.files || []);
      setDropFolder(res.folder || '');
    } catch {
      // ignore
    }
  }, [connectionConfig, connectionState]);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  const pullPhoneClipboard = async () => {
    setClipStatus(null);
    try {
      const txt = await navigator.clipboard.readText();
      setClipText(txt);
      setClipStatus(txt ? 'Loaded from phone clipboard' : 'Phone clipboard is empty');
    } catch {
      setClipStatus('Tap inside the box and paste manually');
    }
  };

  const sendToLaptopClipboard = async (paste: boolean) => {
    if (!clipText) {
      setClipStatus('Enter or paste some text first');
      return;
    }
    haptic(12);
    try {
      await sendCommand('clipboard.set', { text: clipText, paste });
      setClipStatus(paste ? 'Sent & pasted on your laptop' : 'Copied to your laptop clipboard');
    } catch (err) {
      setClipStatus(err instanceof Error ? err.message : 'Failed to send clipboard');
    }
  };

  const readLaptopClipboard = async () => {
    haptic(10);
    setClipStatus(null);
    try {
      const res = await sendCommand<{ text: string }>('clipboard.get', {});
      const txt = res.text || '';
      setLaptopClip(txt);
      if (txt) {
        try {
          await navigator.clipboard.writeText(txt);
          setClipStatus('Copied laptop clipboard to your phone');
        } catch {
          setClipStatus('Loaded laptop clipboard below');
        }
      } else {
        setClipStatus('Laptop clipboard has no text right now');
      }
    } catch (err) {
      setClipStatus(err instanceof Error ? err.message : 'Could not read laptop clipboard');
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !connectionConfig) return;

    setUploading(true);
    setFileStatus(null);
    let sentCount = 0;

    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        setUploadLabel(`Sending ${f.name} (${i + 1}/${files.length})`);
        setUploadPct(0);
        await uploadFileToLaptop(connectionConfig, f, (pct) => setUploadPct(pct));
        sentCount += 1;
      }
      haptic([12, 30, 12]);
      setFileStatus(
        sentCount === 1
          ? `Saved "${files[0].name}" to Downloads\\ControlX`
          : `Saved ${sentCount} files to Downloads\\ControlX`
      );
      await loadRecent();
    } catch (err) {
      setFileStatus(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
      setUploadLabel('');
      setUploadPct(0);
      e.target.value = '';
    }
  };

  const handleOpenFolder = async () => {
    if (!connectionConfig) return;
    haptic(10);
    try {
      await openDropFolderOnLaptop(connectionConfig);
      setFileStatus('Opened Downloads\\ControlX on your laptop');
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      {/* Two-Way Clipboard Sync */}
      <section className="ios-card space-y-3.5 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clipboard className="h-4 w-4 text-[#0A84FF]" />
            <h2 className="ios-section-label">Clipboard Sync</h2>
          </div>
          <button
            type="button"
            onClick={pullPhoneClipboard}
            className="ios-press text-[12px] font-semibold text-[#0A84FF]"
          >
            Paste from Phone
          </button>
        </div>

        <textarea
          rows={3}
          value={clipText}
          onChange={(e) => setClipText(e.target.value)}
          placeholder="Paste a link, OTP, or text to send to your laptop..."
          className="w-full resize-none rounded-[12px] bg-[#2C2C2E] p-3 text-[14px] text-white outline-none placeholder:text-white/38 focus:ring-2 focus:ring-[#0A84FF]"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => sendToLaptopClipboard(false)}
            disabled={connectionState !== 'connected'}
            className="ios-press flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] bg-[#2C2C2E] text-[13px] font-semibold text-white disabled:opacity-45"
          >
            <Copy className="h-4 w-4 text-[#0A84FF]" />
            <span>Copy to Laptop</span>
          </button>
          <button
            type="button"
            onClick={() => sendToLaptopClipboard(true)}
            disabled={connectionState !== 'connected'}
            className="ios-press flex min-h-[42px] items-center justify-center gap-1.5 rounded-[12px] bg-[#0A84FF] text-[13px] font-semibold text-white disabled:opacity-45"
          >
            <ClipboardPaste className="h-4 w-4" />
            <span>Send &amp; Paste</span>
          </button>
        </div>

        <button
          type="button"
          onClick={readLaptopClipboard}
          disabled={connectionState !== 'connected'}
          className="ios-press flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[12px] border border-white/10 bg-[#2C2C2E] text-[13px] font-semibold text-white disabled:opacity-45"
        >
          <Clipboard className="h-4 w-4 text-[#30D158]" />
          <span>Get Laptop Clipboard</span>
        </button>

        {laptopClip !== null && laptopClip.length > 0 && (
          <div className="rounded-[12px] bg-[#121214] border border-white/10 p-3">
            <div className="mb-1 text-[11px] font-semibold text-white/45 uppercase">From Laptop</div>
            <div className="max-h-24 overflow-y-auto break-words text-[13px] text-white/90">{laptopClip}</div>
          </div>
        )}

        {clipStatus && (
          <div className="flex items-center gap-1.5 text-[12px] text-[#30D158]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{clipStatus}</span>
          </div>
        )}
      </section>

      {/* Instant Wi-Fi File & Photo Drop */}
      <section className="ios-card space-y-3.5 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#0A84FF]" />
            <h2 className="ios-section-label">Send Photos &amp; Files</h2>
          </div>
          <button
            type="button"
            onClick={handleOpenFolder}
            disabled={connectionState !== 'connected'}
            className="ios-press inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A84FF] disabled:opacity-45"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Open Folder</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFilesSelected}
          className="hidden"
        />

        <button
          type="button"
          disabled={uploading || connectionState !== 'connected'}
          onClick={() => fileInputRef.current?.click()}
          className="ios-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#0A84FF] text-[15px] font-semibold text-white disabled:opacity-45"
        >
          <Upload className="h-4.5 w-4.5" />
          <span>{uploading ? 'Sending...' : 'Choose Photos or Files'}</span>
        </button>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-[12px] text-white/70">
              <span className="truncate">{uploadLabel}</span>
              <span className="font-mono-num font-semibold text-[#0A84FF]">{uploadPct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2C2C2E]">
              <div className="h-full rounded-full bg-[#0A84FF]" style={{ width: `${uploadPct}%` }} />
            </div>
          </div>
        )}

        {fileStatus && (
          <div className="rounded-[12px] bg-[#30D158]/14 px-3 py-2.5 text-[12px] text-emerald-100">
            {fileStatus}
          </div>
        )}

        {dropFolder && (
          <div className="font-mono-num truncate text-[11px] text-white/40">Saves to {dropFolder}</div>
        )}

        {recentFiles.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white/50 uppercase">Recent Transfers</span>
              <button type="button" onClick={loadRecent} className="ios-press text-[#0A84FF]">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="divide-y divide-white/[0.07] rounded-[14px] bg-[#2C2C2E] overflow-hidden">
              {recentFiles.slice(0, 6).map((item) => (
                <div key={`${item.filename}_${item.modified_at}`} className="flex items-center justify-between px-3 py-2.5 text-[12px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileIcon className="h-3.5 w-3.5 shrink-0 text-[#0A84FF]" />
                    <span className="truncate text-white">{item.filename}</span>
                  </div>
                  <span className="font-mono-num ml-2 shrink-0 text-[11px] text-white/50">
                    {formatBytes(item.size_bytes)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
