/**
 * Pluggable local OCR adapter.
 * Default engine: tesseract.js (Apache-2.0) — runs in-browser/Node without uploading images.
 */

export function createOcrAdapter({engine = 'tesseract', workerPath, langPath, corePath} = {}) {
  if (engine !== 'tesseract') throw new Error('Unsupported OCR engine: ' + engine);
  return {
    id: 'tesseract',
    license: 'Apache-2.0',
    uploadsImages: false,
    workerPath: workerPath || null,
    langPath: langPath || null,
    corePath: corePath || null,
    _worker: null,
  };
}

export async function recognizeText(adapter, imageSource, {
  language = 'eng',
  rectangle = null,
  onProgress = null,
  signal = null,
} = {}) {
  if (!adapter || adapter.id !== 'tesseract') throw new Error('Tesseract adapter required');
  if (signal?.aborted) throw new Error('OCR cancelled');

  const Tesseract = (await import('tesseract.js')).default;
  const opts = {
    logger: (m) => {
      if (signal?.aborted) return;
      if (typeof onProgress === 'function' && m.status === 'recognizing text') {
        onProgress({status: m.status, progress: m.progress ?? 0});
      }
    },
  };
  if (adapter.workerPath) opts.workerPath = adapter.workerPath;
  if (adapter.langPath) opts.langPath = adapter.langPath;
  if (adapter.corePath) opts.corePath = adapter.corePath;

  const recognizeOpts = rectangle ? {rectangle} : undefined;
  try {
    const result = await Tesseract.recognize(imageSource, language, opts, recognizeOpts);
    if (signal?.aborted) throw new Error('OCR cancelled');
    return {
      text: result.data?.text || '',
      confidence: typeof result.data?.confidence === 'number' ? result.data.confidence : null,
      words: (result.data?.words || []).map((w) => ({
        text: w.text,
        confidence: w.confidence,
        bbox: w.bbox,
      })),
      engine: 'tesseract',
      uploaded: false,
    };
  } catch (e) {
    if (signal?.aborted || /cancelled/i.test(String(e?.message || e))) throw new Error('OCR cancelled');
    throw new Error('OCR failed: ' + (e?.message || String(e)));
  }
}

/** Deterministic fake adapter for unit tests / CI fixtures. */
export function createFakeOcrAdapter(responses = {}) {
  return {
    id: 'fake',
    license: 'test',
    uploadsImages: false,
    async recognize(imageSource) {
      const key = typeof imageSource === 'string' ? imageSource : (imageSource?.name || 'default');
      const hit = responses[key] || responses.default;
      if (!hit) throw new Error('No fake OCR response for ' + key);
      return {
        text: hit.text,
        confidence: hit.confidence ?? 90,
        words: hit.words || [],
        engine: 'fake',
        uploaded: false,
      };
    },
  };
}

export async function recognizeWithAdapter(adapter, imageSource, options = {}) {
  if (adapter.id === 'fake') {
    if (options.signal?.aborted) throw new Error('OCR cancelled');
    if (options.onProgress) options.onProgress({status: 'recognizing text', progress: 1});
    return adapter.recognize(imageSource);
  }
  return recognizeText(adapter, imageSource, options);
}
