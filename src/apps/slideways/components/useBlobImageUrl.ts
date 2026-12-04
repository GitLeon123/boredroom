import { useEffect, useState } from 'react';
import { useWorkspace } from '@/storage';

interface CacheEntry {
  url: string;
  promise?: Promise<string | null>;
}

const blobUrlCache = new Map<string, CacheEntry>();

export function useBlobImageUrl(imageBlobId?: string, fallbackUrl?: string): string | null {
  const { drive } = useWorkspace();
  const [resolved, setResolved] = useState<string | null>(() => {
    if (!imageBlobId) return fallbackUrl ?? null;
    const hit = blobUrlCache.get(imageBlobId);
    return hit?.url || fallbackUrl || null;
  });

  useEffect(() => {
    if (!imageBlobId) {
      setResolved(fallbackUrl ?? null);
      return;
    }

    const existing = blobUrlCache.get(imageBlobId);
    if (existing?.url) {
      setResolved(existing.url);
      return;
    }

    let cancelled = false;
    const pending =
      existing?.promise ??
      drive.getBlob(imageBlobId).then((blob) => {
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        blobUrlCache.set(imageBlobId, { url });
        return url;
      });

    if (!existing) {
      blobUrlCache.set(imageBlobId, { url: '', promise: pending });
    }

    void pending.then((url) => {
      if (!cancelled) {
        setResolved(url ?? fallbackUrl ?? null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [drive, fallbackUrl, imageBlobId]);

  return resolved;
}
