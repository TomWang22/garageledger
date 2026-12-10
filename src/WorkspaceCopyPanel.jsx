import React, {useState} from 'react';
import {
  previewWorkspaceCopy,
  authorizeWorkspaceCopy,
  DEFAULT_PERSONAL_DESTINATION,
} from './workspace-copy.js';
import {apiPathForWorkspace} from './workspace-slot.js';

/**
 * Explicit preview → authorize named-workspace copy (e.g. validation → personal-garage).
 */
export function WorkspaceCopyPanel({session, workspaceId, state, apiBase, auth}) {
  const [destId, setDestId] = useState(DEFAULT_PERSONAL_DESTINATION);
  const [allowOverwrite, setAllowOverwrite] = useState(false);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(path, options) {
    const h = await fetch(`${apiBase}/health`).then((r) => r.json());
    if (h.mode !== (session ? 'account' : 'local')) throw Error('API mode does not match this workspace');
    const headers = {...options?.headers};
    if (session) {
      const {data} = await auth.auth.getSession();
      if (data.session?.user.id !== session.user.id) throw Error('Session changed');
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
    const r = await fetch(apiBase + path, {...options, headers});
    const d = await r.json();
    if (!r.ok) throw Error(d.error || 'Request failed');
    return d;
  }

  async function runPreview() {
    setBusy(true);
    setMessage('');
    try {
      if (!workspaceId) throw Error('Open a named source workspace (?workspace=validation-rc1-276) to copy from');
      let destExists = false;
      try {
        await request(apiPathForWorkspace(destId));
        destExists = true;
      } catch {
        destExists = false;
      }
      const p = previewWorkspaceCopy(state, {
        sourceId: workspaceId,
        destId,
        destExists,
        allowOverwrite,
      });
      setPreview(p);
      setMessage(p.ok
        ? `Preview OK — ${p.carCount} cars; ${p.acceptance_tooling_configurations} acceptance-tooling (remain pending review); ${p.operator_configurations} operator-labeled.`
        : `Preview blocked: ${(p.blockers || []).join(', ')}`);
    } catch (e) {
      setPreview(null);
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runAuthorize() {
    setBusy(true);
    setMessage('');
    try {
      if (!preview?.ok) throw Error('Run a successful preview first');
      if (!confirm(
        `Create workspace copy ${preview.destId} from ${preview.sourceId}?\n\n`
        + 'Acceptance-tooling configurations are NOT relabeled to operator confirmation. '
        + 'local and the source validation workspace are not overwritten.',
      )) return;
      const authz = authorizeWorkspaceCopy(state, preview, {authorized: true, destId: preview.destId});
      if (!authz.ok) throw Error((authz.reasons || []).join(', '));
      let revision = '0';
      if (preview.destExists && allowOverwrite) {
        const cur = await request(apiPathForWorkspace(preview.destId));
        revision = cur.revision;
      }
      const saved = await request(apiPathForWorkspace(preview.destId), {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({revision, state: authz.state}),
      });
      setMessage(
        `Copied to ${preview.destId} · revision ${saved.revision}. `
        + `Open ?workspace=${preview.destId}. local untouched=${saved.local_untouched !== false}.`,
      );
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article>
      <h2>Personal workspace copy</h2>
      <p className="muted">
        Explicit preview and authorization required. Suggested destination <code>personal-garage</code>.
        Does not overwrite <code>local</code> or the validation source. Acceptance-tooling installed configurations
        remain pending operator review (kinds are not silently relabeled).
      </p>
      <div className="toolbar">
        <label>
          Destination id
          <input
            aria-label="Destination workspace id"
            value={destId}
            onChange={(e) => { setDestId(e.target.value); setPreview(null); }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            aria-label="Allow overwrite existing destination"
            checked={allowOverwrite}
            onChange={(e) => { setAllowOverwrite(e.target.checked); setPreview(null); }}
          />
          {' '}Allow overwrite existing destination
        </label>
        <button type="button" disabled={busy} onClick={runPreview}>Preview copy</button>
        <button type="button" className="primary" disabled={busy || !preview?.ok} onClick={runAuthorize}>
          Authorize and create copy
        </button>
      </div>
      {preview && (
        <p className="muted">
          Source {preview.sourceId || '—'} → {preview.destId} · cars {preview.carCount}
          · acceptance {preview.acceptance_tooling_configurations}
          · operator {preview.operator_configurations}
          · unconfirmed {preview.unconfirmed_configurations}
          · destExists {String(preview.destExists)}
        </p>
      )}
      <p role="status">{message}</p>
    </article>
  );
}
