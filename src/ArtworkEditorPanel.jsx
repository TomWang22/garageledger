/**
 * Dedicated Artwork tab for Collection Edit.
 * Uploads go to the authenticated owner API (or local /dev artwork in lab mode).
 * Preview object URLs are ephemeral UI only — persistence is server-side.
 */
import React, {useEffect, useRef, useState} from 'react';
import {
  MAX_ARTWORK_BYTES,
  artworkAssetUrl,
  canonicalCarId,
  ownerArtworkAssetUrl,
} from './artwork-import.js';
import {localAccountRequestInit} from './local-account.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';

const ACCEPT = 'image/webp,image/png,image/jpeg,.webp,.png,.jpg,.jpeg';
const MAX_MB = MAX_ARTWORK_BYTES / (1024 * 1024);

function assetUrl(apiBase, carId, mode) {
  return mode === 'owner' ? ownerArtworkAssetUrl(apiBase, carId) : artworkAssetUrl(apiBase, carId);
}

function validatePick(file) {
  if (!file) return 'Choose an image first.';
  if (file.size > MAX_ARTWORK_BYTES) return `Image is too large (max ${MAX_MB} MB).`;
  const type = String(file.type || '').toLowerCase();
  if (type && !['image/webp', 'image/png', 'image/jpeg'].includes(type)) {
    return 'Supported formats: WebP, PNG, JPEG.';
  }
  return null;
}

export function ArtworkEditorPanel({
  carId,
  carName,
  apiBase,
  mode = 'dev',
  csrfToken = null,
  registry,
  onChanged,
}) {
  const id = canonicalCarId(carId);
  const inputRef = useRef(null);
  const [rights, setRights] = useState(false);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const hasLocal = Boolean(id && registry?.byCarId?.[id]?.localOverride);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!id || !apiBase) {
    return (
      <section className="artwork-editor" aria-label="Vehicle artwork">
        <p className="muted">Artwork editing requires a signed-in account or local artwork API.</p>
      </section>
    );
  }

  function pick(next) {
    setError('');
    setMessage('');
    const reason = validatePick(next);
    if (reason) {
      setFile(null);
      setError(reason);
      return;
    }
    setFile(next);
  }

  function onFileInput(event) {
    pick(event.target.files?.[0] || null);
    event.target.value = '';
  }

  function onDrop(event) {
    event.preventDefault();
    setDragOver(false);
    pick(event.dataTransfer?.files?.[0] || null);
  }

  async function save(event) {
    event.preventDefault();
    if (!rights) {
      setError('Confirm you have the rights to use this image.');
      return;
    }
    const reason = validatePick(file);
    if (reason) {
      setError(reason);
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const headers = {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Artwork-Rights': 'affirmed',
      };
      const init = mode === 'owner'
        ? localAccountRequestInit({method: 'PUT', headers, body: await file.arrayBuffer()}, csrfToken)
        : {method: 'PUT', headers, body: await file.arrayBuffer()};
      const response = await fetch(assetUrl(apiBase, id, mode), init);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Artwork was not saved');
      setFile(null);
      setMessage(hasLocal ? 'Artwork replaced.' : 'Artwork saved.');
      await onChanged?.();
    } catch (err) {
      setError(err.message || 'Artwork was not saved');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!hasLocal) return;
    if (!confirm(`Remove artwork for ${carName || id}?`)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const init = mode === 'owner'
        ? localAccountRequestInit({method: 'DELETE'}, csrfToken)
        : {method: 'DELETE'};
      const response = await fetch(assetUrl(apiBase, id, mode), init);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Artwork was not removed');
      setFile(null);
      setRights(false);
      setMessage('Artwork removed.');
      await onChanged?.();
    } catch (err) {
      setError(err.message || 'Artwork was not removed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="artwork-editor" aria-label="Vehicle artwork">
      <h3>Artwork</h3>
      <p className="muted">
        WebP, PNG, or JPEG · max {MAX_MB} MB. Stored on the server under your account — not in browser storage.
      </p>

      <div className="artwork-editor-preview" aria-label="Current artwork">
        <span className="collection-caption">Current</span>
        <VehicleArtwork carId={id} size="card" alt={carName || id} registry={registry} />
      </div>

      <form className="artwork-editor-form" onSubmit={save}>
        <label className="artwork-editor-rights">
          <input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} />
          {' '}I have the rights to use this image in my GarageLedger account.
        </label>

        <div
          className={dragOver ? 'artwork-dropzone is-dragover' : 'artwork-dropzone'}
          onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <p>Drag and drop an image here, or choose a file.</p>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            onChange={onFileInput}
            aria-label={hasLocal ? 'Replace artwork file' : 'Choose artwork file'}
          />
        </div>

        {previewUrl ? (
          <div className="artwork-editor-preview" aria-label="Preview before save">
            <span className="collection-caption">Preview before save</span>
            <div className="vehicle-artwork vehicle-artwork-card" style={{aspectRatio: '16 / 9'}}>
              <img src={previewUrl} alt="" />
            </div>
            <p className="muted">{file?.name} · {Math.round((file?.size || 0) / 1024)} KB</p>
          </div>
        ) : null}

        <div className="artwork-editor-actions">
          <button type="submit" className="primary" disabled={busy || !rights || !file}>
            {hasLocal ? 'Replace artwork' : 'Save artwork'}
          </button>
          {hasLocal ? (
            <button type="button" disabled={busy} onClick={remove}>Remove artwork</button>
          ) : null}
        </div>
      </form>

      {message ? <p className="artwork-editor-success" role="status">{message}</p> : null}
      {error ? <p className="artwork-editor-error" role="alert">{error}</p> : null}
    </section>
  );
}
