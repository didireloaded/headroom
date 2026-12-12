importScripts("ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = false;
ort.env.wasm.wasmPaths = new URL(".", location.href).href;
let model, vocab, examples;
// Uncased WordPiece, attention-weighted mean pooling and cosine matching.
function tokens(q) {
  const ids = [101];
  for (const word of q
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+|[^\s]/gu) || []) {
    let start = 0,
      pieces = [];
    while (start < word.length) {
      let end = word.length,
        id;
      while (end > start) {
        id = vocab.get((start ? "##" : "") + word.slice(start, end));
        if (id !== undefined) break;
        end--;
      }
      if (end === start) {
        pieces = [100];
        break;
      }
      pieces.push(id);
      start = end;
    }
    ids.push(...pieces);
    if (ids.length >= 95) break;
  }
  return ids.slice(0, 95).concat(102);
}
async function encode(q) {
  const ids = tokens(q);
  const tensor = (a) =>
    new ort.Tensor("int64", BigInt64Array.from(a, BigInt), [1, ids.length]);
  const result = await model.run({
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    token_type_ids: tensor(ids.map(() => 0)),
  });
  const out = Object.values(result)[0],
    v = new Float32Array(out.dims.at(-1));
  out.data.forEach((x, i) => (v[i % v.length] += x));
  let norm = Math.hypot(...v);
  return Array.from(v, (x) => x / norm);
}
async function init() {
  const [session, words] = await Promise.all([
    ort.InferenceSession.create("encoder.onnx", {
      executionProviders: ["wasm"],
    }),
    fetch("vocab.txt").then((r) => r.text()),
  ]);
  model = session;
  vocab = new Map(words.split(/\r?\n/).map((s, i) => [s, i]));
}
onmessage = async ({ data }) => {
  try {
    if (!model) await init();
    if (data.train) {
      let result = [];
      for (const [label, questions] of Object.entries(data.train))
        for (let q of questions)
          result.push([
            label,
            (await encode(q)).map((x) => Math.round(x * 100000)),
          ]);
      postMessage(result);
      return;
    }
    examples ??= await fetch("intents.json").then((r) => r.json());
    const v = await encode(data.q);
    let scores = {};
    for (const [label, w] of examples)
      scores[label] = Math.max(
        scores[label] || 0,
        v.reduce((s, x, i) => s + x * w[i], 0) / 100000,
      );
    postMessage({
      matches: Object.entries(scores)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3),
    });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
