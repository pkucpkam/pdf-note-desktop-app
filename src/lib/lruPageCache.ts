/**
 * lruPageCache.ts
 *
 * A simple LRU (Least-Recently-Used) cache for rendered PDF page bitmaps.
 *
 * When a page scrolls back into the viewport after being evicted by the
 * virtual list, we can paint the cached bitmap onto the canvas instantly
 * instead of waiting for pdfjs to re-render. This makes back-and-forth
 * scrolling feel smooth.
 *
 * Cache key: `${pageNumber}:${scale.toFixed(3)}` — a new scale busts old entries.
 * Max size: LRU_CAPACITY (default 10). Evicted entries have their ImageBitmap closed
 * to free GPU/memory resources.
 *
 * Usage (module-level singleton):
 *   import { lruPageCache } from "./lruPageCache";
 *   lruPageCache.set(pageNum, scale, bitmap);
 *   const bmp = lruPageCache.get(pageNum, scale); // undefined if evicted
 */

const LRU_CAPACITY = 10;

function cacheKey(pageNumber: number, scale: number): string {
  return `${pageNumber}:${scale.toFixed(3)}`;
}

class LruPageCache {
  // Map preserves insertion order; we use "move-to-end on access" pattern
  private cache = new Map<string, ImageBitmap>();

  get(pageNumber: number, scale: number): ImageBitmap | undefined {
    const key = cacheKey(pageNumber, scale);
    const bmp = this.cache.get(key);
    if (bmp) {
      // Move to end (most-recently-used)
      this.cache.delete(key);
      this.cache.set(key, bmp);
    }
    return bmp;
  }

  set(pageNumber: number, scale: number, bitmap: ImageBitmap): void {
    const key = cacheKey(pageNumber, scale);

    // If key already exists, delete so it gets re-inserted at the end
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // Evict LRU entry if at capacity
    if (this.cache.size >= LRU_CAPACITY) {
      const lruKey = this.cache.keys().next().value;
      if (lruKey !== undefined) {
        const lruBitmap = this.cache.get(lruKey);
        lruBitmap?.close(); // release GPU memory
        this.cache.delete(lruKey);
      }
    }

    this.cache.set(key, bitmap);
  }

  /** Remove all entries for a given page (e.g. when scale changes globally) */
  invalidatePage(pageNumber: number): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${pageNumber}:`)) {
        this.cache.get(key)?.close();
        this.cache.delete(key);
      }
    }
  }

  /** Clear all cached bitmaps (e.g. when a new PDF is opened) */
  clear(): void {
    for (const bmp of this.cache.values()) {
      bmp.close();
    }
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}

/** Singleton LRU cache shared across all PdfPage instances */
export const lruPageCache = new LruPageCache();
