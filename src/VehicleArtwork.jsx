import React, {useEffect, useRef, useState} from 'react';
import {isSilhouetteAsset, SILHOUETTE_ASSET_URL} from './artwork-sources.js';
import {
  artworkDisplayStatus,
  artworkQueue,
  handleArtworkError,
  loadImageRegistry,
  normalizeArtworkSize,
  resolveVehicleImage,
} from './image-registry.js';

const SIZE_CLASS = {
  thumb: 'vehicle-artwork-thumb',
  card: 'vehicle-artwork-card',
  compare: 'vehicle-artwork-compare',
};

function frameFor(status) {
  switch (status) {
    case 'ready':
    case 'silhouette':
      return 'image';
    case 'placeholder':
    case 'unauthorized':
      return 'placeholder';
    default: {
      const unexpected = status;
      throw new Error(`Unexpected artwork status: ${String(unexpected)}`);
    }
  }
}

function GenericCarSilhouette() {
  return (
    <svg viewBox="0 0 320 180" fill="none" aria-hidden="true">
      <g stroke="#b7c0cc" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        <ellipse cx="176" cy="148" rx="108" ry="7" fill="#0c121c" stroke="none" />
        <path fill="#1b2433" d="M92 124 118 92 168 84 196 56 248 50 286 78 292 108 270 128 124 136 96 128Z" />
        <path d="M118 92 108 118" />
        <path d="M168 84 196 56" />
        <path d="M248 50 270 78 286 78" />
        <path d="M124 136 152 122 170 88" />
        <path fill="#121822" d="M132 86 162 62 210 58 232 84 168 90Z" />
        <path d="M162 62 196 78" />
        <circle cx="126" cy="126" r="18" fill="#121822" />
        <circle cx="126" cy="126" r="7" />
        <circle cx="236" cy="118" r="16" fill="#121822" />
        <circle cx="236" cy="118" r="6" />
        <path d="M98 110h18" />
        <path d="M104 118h14" />
      </g>
    </svg>
  );
}

/**
 * Fixed 16/9 frame. HTTP/1.1 keeps 6 images in flight; HTTP/2 allows more.
 * The slot is released on load and on error; the img stays mounted after a successful load
 * so later cards can acquire. A broken photo falls back to the silhouette and does not
 * retry the same url. The silhouette itself is an img, with an inline copy if that asset fails.
 */
export function VehicleArtwork({carId, size = 'card', alt = '', className = '', registry}) {
  const safeSize = normalizeArtworkSize(size);
  const [loaded] = useState(() => loadImageRegistry());
  const source = registry ?? loaded;
  const resolved = resolveVehicleImage(carId, source);
  const [failure, setFailure] = useState(null);
  const [imageMounted, setImageMounted] = useState(false);
  const holdingRef = useRef(false);
  const resolution = failure ?? resolved;
  const mayRequest = frameFor(resolution.status) === 'image' && Boolean(resolution.url);
  const showImage = mayRequest && imageMounted;
  const label = alt || carId || 'Vehicle';
  const silhouette = resolution.status === 'silhouette' || isSilhouetteAsset(resolution.url);

  function releaseSlot() {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    artworkQueue.release();
  }

  useEffect(() => {
    setFailure(null);
  }, [carId, resolved.status, resolved.url]);

  useEffect(() => {
    if (!mayRequest) {
      setImageMounted(false);
      return undefined;
    }
    let cancelled = false;
    setImageMounted(false);
    artworkQueue.acquire().then(() => {
      if (cancelled) {
        artworkQueue.release();
        return;
      }
      holdingRef.current = true;
      setImageMounted(true);
    });
    return () => {
      cancelled = true;
      releaseSlot();
    };
  }, [carId, mayRequest, resolution.url]);

  return (
    <div
      className={['vehicle-artwork', SIZE_CLASS[safeSize], className].filter(Boolean).join(' ')}
      style={{aspectRatio: 'var(--vehicle-artwork-ratio, 16 / 9)'}}
      data-artwork-status={artworkDisplayStatus({
        showing: showImage,
        waiting: mayRequest && !showImage,
        status: resolution.status,
      })}
      data-artwork-size={safeSize}
      data-artwork-source={resolution.source || undefined}
    >
      {showImage ? (
        <img
          className={silhouette ? 'vehicle-artwork-placeholder vehicle-artwork-silhouette' : undefined}
          src={resolution.url}
          alt={label}
          loading="lazy"
          decoding="async"
          onLoad={releaseSlot}
          onError={() => {
            releaseSlot();
            if (resolution.status === 'silhouette' || isSilhouetteAsset(resolution.url)) {
              setFailure(handleArtworkError(resolution));
              return;
            }
            setFailure({
              status: 'silhouette',
              url: SILHOUETTE_ASSET_URL,
              source: 'gl_silhouette',
              sizeHint: resolution.sizeHint || '16 / 9',
            });
          }}
        />
      ) : (
        <div className="vehicle-artwork-placeholder vehicle-artwork-fallback" role="img" aria-label={label}>
          <GenericCarSilhouette />
        </div>
      )}
    </div>
  );
}
