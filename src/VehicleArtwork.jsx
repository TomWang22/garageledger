import React, {useEffect, useState} from 'react';
import {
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

function artworkInitials(label) {
  const parts = String(label || '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] || '?';
  const second = parts[1]?.[0] || '';
  return `${first}${second}`.toUpperCase();
}

function frameFor(status) {
  switch (status) {
    case 'ready':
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

/**
 * Fixed 16/9 frame. Requests at most 6 images at a time.
 * Unauthorized, missing, and broken urls render the placeholder and do not retry.
 */
export function VehicleArtwork({carId, size = 'card', alt = '', className = '', registry}) {
  const safeSize = normalizeArtworkSize(size);
  const [loaded] = useState(() => loadImageRegistry());
  const source = registry ?? loaded;
  const resolved = resolveVehicleImage(carId, source);
  const [failure, setFailure] = useState(null);
  const [slotGranted, setSlotGranted] = useState(false);
  const resolution = failure ?? resolved;
  const mayRequest = frameFor(resolution.status) === 'image' && Boolean(resolution.url);
  const showImage = mayRequest && slotGranted;
  const label = alt || carId || 'Vehicle';

  useEffect(() => {
    setFailure(null);
  }, [carId, resolved.status, resolved.url]);

  useEffect(() => {
    if (!mayRequest) {
      setSlotGranted(false);
      return undefined;
    }
    let cancelled = false;
    let holding = false;
    setSlotGranted(false);
    artworkQueue.acquire().then(() => {
      if (cancelled) {
        artworkQueue.release();
        return;
      }
      holding = true;
      setSlotGranted(true);
    });
    return () => {
      cancelled = true;
      if (holding) artworkQueue.release();
    };
  }, [carId, mayRequest, resolution.url]);

  return (
    <div
      className={['vehicle-artwork', SIZE_CLASS[safeSize], className].filter(Boolean).join(' ')}
      style={{aspectRatio: '16 / 9'}}
      data-artwork-status={showImage ? 'ready' : resolution.status}
      data-artwork-size={safeSize}
    >
      {showImage ? (
        <img
          src={resolution.url}
          alt={label}
          loading="lazy"
          decoding="async"
          onError={() => setFailure(handleArtworkError(resolution))}
        />
      ) : (
        <div className="vehicle-artwork-placeholder" role="img" aria-label={label}>
          <span aria-hidden="true">{artworkInitials(label)}</span>
        </div>
      )}
    </div>
  );
}
