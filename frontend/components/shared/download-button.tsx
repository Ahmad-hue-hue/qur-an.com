"use client";

import { useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon, Download01Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  filenameFromStorageUrl,
  sanitizeDownloadName,
  downloadStorageFile,
} from "@/lib/download";
import { audioExtensionFromUrl } from "@/lib/lesson-audio";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface DownloadButtonProps {
  url?: string;
  filename?: string;
  label?: string;
  className?: string;
  variant?: "outline" | "ghost";
  fullWidth?: boolean;
  tone?: "default" | "gold";
  rememberDownloaded?: boolean;
}

const toneClasses = {
  default: "",
  gold: "border-gold bg-gold text-emerald-deep hover:bg-gold/90 hover:text-emerald-deep",
};

export function DownloadButton({
  url,
  filename,
  label = "Download",
  className,
  variant = "outline",
  fullWidth = false,
  tone = "default",
  rememberDownloaded = false,
}: DownloadButtonProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadTracking, setDownloadTracking] = useState<{
    url: string;
    key: string;
    downloaded: boolean;
  } | null>(null);
  const currentTracking =
    rememberDownloaded && downloadTracking?.url === url
      ? downloadTracking
      : null;
  const downloaded = currentTracking?.downloaded ?? false;
  const trackingKey = currentTracking?.key || null;

  useEffect(() => {
    if (!rememberDownloaded || !url) return;

    let active = true;
    void getSupabase().auth.getUser().then(({ data, error }) => {
      if (!active) return;
      if (error || !data.user) {
        setDownloadTracking({ url, key: "", downloaded: false });
        return;
      }

      const key = `tajweed-audio-download:${data.user.id}:${url}`;
      let isDownloaded = false;
      try {
        isDownloaded = window.localStorage.getItem(key) === "done";
      } catch {
        isDownloaded = false;
      }
      setDownloadTracking({ url, key, downloaded: isDownloaded });
    });

    return () => {
      active = false;
    };
  }, [rememberDownloaded, url]);

  if (!url) {
    return (
      <Button
        variant={variant}
        className={cn(
          fullWidth && "w-full gap-2",
          toneClasses[tone],
          tone === "gold" && "opacity-60",
          className
        )}
        disabled
      >
        <HugeiconsIcon icon={Download01Icon} size={18} />
        <span className="truncate">{label}</span>
      </Button>
    );
  }

  const ext = url.includes(".pdf")
    ? "pdf"
    : audioExtensionFromUrl(url);
  const resolvedName =
    filename ??
    filenameFromStorageUrl(url, sanitizeDownloadName(label, ext));

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      let activeTrackingKey = trackingKey;
      if (rememberDownloaded && !activeTrackingKey) {
        const { data, error } = await getSupabase().auth.getUser();
        if (error || !data.user) {
          throw new Error("Could not verify your student account. Refresh and try again.");
        }
        activeTrackingKey = `tajweed-audio-download:${data.user.id}:${url}`;
      }

      if (rememberDownloaded && activeTrackingKey) {
        try {
          if (window.localStorage.getItem(activeTrackingKey) === "done") {
            setDownloadTracking({ url, key: activeTrackingKey, downloaded: true });
            toast.info("This audio has already been downloaded on this device.");
            return;
          }
        } catch {
          // Continue with this download if browser storage is unavailable.
        }
      }

      await downloadStorageFile(url, resolvedName);
      if (rememberDownloaded) {
        if (activeTrackingKey) {
          try {
            window.localStorage.setItem(activeTrackingKey, "done");
          } catch {
            // Keep the completed state for this page even if storage is unavailable.
          }
        }
        setDownloadTracking({
          url,
          key: activeTrackingKey ?? "",
          downloaded: true,
        });
      }
      toast.success(rememberDownloaded ? "Audio download complete." : `${label} downloaded.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `Could not download ${label.toLowerCase()}.`
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Button
      variant={variant}
      className={cn(
        fullWidth && "w-full gap-2",
        toneClasses[tone],
        className
      )}
      disabled={downloading}
      onClick={() => void handleDownload()}
      aria-live="polite"
    >
      <HugeiconsIcon icon={downloaded ? CheckmarkCircle02Icon : Download01Icon} size={18} />
      <span className="truncate">
        {downloading
          ? "Downloading..."
          : downloaded && rememberDownloaded
            ? "Already downloaded"
            : label}
      </span>
    </Button>
  );
}
