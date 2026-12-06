// All coordinates exposed to review and discussion refer to the unchanged PNG.
// The geometry identifies places to ask about, without interpreting handwriting.
const limit = 64;

function isInk(data, i) {
  return data[i + 3] >= 96 && Math.min(data[i], data[i + 1], data[i + 2]) <= 198;
}

function runs(counts, bridge = 0) {
  const found = [];
  for (let i = 0; i < counts.length; i++) {
    if (!counts[i]) continue;
    const last = found.at(-1);
    if (last && i - last.end <= bridge + 1) last.end = i;
    else found.push({ start: i, end: i });
  }
  return found;
}

function normalized(b, w, h) {
  return {
    left: Math.max(0, Math.floor((b.left * 1000) / w)),
    top: Math.max(0, Math.floor((b.top * 1000) / h)),
    right: Math.min(1000, Math.ceil((b.right * 1000) / w)),
    bottom: Math.min(1000, Math.ceil((b.bottom * 1000) / h)),
  };
}

export function scanInk(data, width, height) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 1600 ||
    height > 1600 ||
    data?.length !== width * height * 4
  )
    return null;
  const rows = new Uint16Array(height);
  const ink = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isInk(data, (y * width + x) * 4)) continue;
      rows[y]++;
      ink.left = Math.min(ink.left, x);
      ink.right = Math.max(ink.right, x + 1);
    }
    if (rows[y]) {
      ink.top = Math.min(ink.top, y);
      ink.bottom = y + 1;
    }
  }
  const initial = runs(rows);
  const heights = initial
    .map((r) => r.end - r.start + 1)
    .filter((n) => n >= 3)
    .sort((a, b) => a - b);
  const typical = heights[Math.floor(heights.length / 2)] || 3;
  const bands = [];
  for (const row of runs(rows, Math.min(12, Math.max(2, Math.round(typical * 0.25))))) {
    const columns = new Uint16Array(width);
    for (let y = row.start; y <= row.end; y++)
      for (let x = ink.left; x < ink.right; x++) if (isInk(data, (y * width + x) * 4)) columns[x]++;
    // Widely separated columns can contain separate pieces of work.
    const gap = Math.max(10, Math.round((row.end - row.start + 1) * 3), Math.round(width * 0.09));
    for (const group of runs(columns, gap)) {
      let mass = 0;
      for (let x = group.start; x <= group.end; x++) mass += columns[x];
      if (mass < 6 || Math.max(row.end - row.start, group.end - group.start) < 3) continue;
      let first = row.end,
        last = row.start;
      for (let y = row.start; y <= row.end; y++)
        for (let x = group.start; x <= group.end; x++)
          if (isInk(data, (y * width + x) * 4)) {
            first = Math.min(first, y);
            last = Math.max(last, y);
            break;
          }
      const pad = Math.max(1, Math.round(Math.min(width, height) * 0.004));
      bands.push({
        id: bands.length + 1,
        bounds: normalized(
          {
            left: group.start - pad,
            top: first - pad,
            right: group.end + 1 + pad,
            bottom: last + 1 + pad,
          },
          width,
          height
        ),
      });
      if (bands.length === limit) break;
    }
    if (bands.length === limit) break;
  }
  return { width, height, ink: initial.length ? ink : null, bands, data };
}

export function isReviewPng(value) {
  return (
    typeof value === 'string' &&
    value.length <= 6666690 &&
    /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(value)
  );
}

export async function readReviewPixels(source) {
  if (!isReviewPng(source)) throw new Error('Unavailable working image');
  const img = new Image();
  img.src = source;
  await img.decode();
  const width = img.naturalWidth,
    height = img.naturalHeight;
  if (!width || !height || width > 1600 || height > 1600)
    throw new Error('Unsupported working image');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return scanInk(ctx.getImageData(0, 0, width, height).data, width, height);
}

// An older submission may have only its original PNG. A step question can
// still use the exact selected ink without borrowing from any other rendering.
export async function cropReviewPng(source, bounds) {
  if (
    !isReviewPng(source) ||
    !isFrame(bounds) ||
    bounds.left < 0 ||
    bounds.top < 0 ||
    bounds.right > 1000 ||
    bounds.bottom > 1000
  )
    return null;
  const img = new Image();
  img.src = source;
  await img.decode();
  const w = img.naturalWidth,
    h = img.naturalHeight;
  if (!w || !h || w > 1600 || h > 1600) return null;
  const left = Math.max(0, Math.floor(((bounds.left - 10) * w) / 1000)),
    top = Math.max(0, Math.floor(((bounds.top - 10) * h) / 1000));
  const width = Math.min(w, Math.ceil(((bounds.right + 10) * w) / 1000)) - left,
    height = Math.min(h, Math.ceil(((bounds.bottom + 10) * h) / 1000)) - top;
  if (width < 1 || height < 1) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(img, left, top, width, height, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

export function isFrame(f) {
  return (
    f &&
    [f.left, f.top, f.right, f.bottom].every(Number.isFinite) &&
    f.right > f.left &&
    f.bottom > f.top
  );
}

// A legacy board exported from world origin (0,0) with a single scale. Match
// the old raster to a fresh rendering in its known frame, in both directions.
// Bounding boxes alone cannot distinguish two pages with different handwriting.
export function recoverReviewFrame(saved, current, world) {
  if (!saved?.ink || !current?.ink || !isFrame(world)) return null;
  const wi = current.ink,
    si = saved.ink;
  const dx = (world.right - world.left) / current.width,
    dy = (world.bottom - world.top) / current.height;
  const extents = [
    world.left + wi.left * dx,
    world.top + wi.top * dy,
    world.left + wi.right * dx,
    world.top + wi.bottom * dy,
  ];
  const original = [si.left, si.top, si.right, si.bottom];
  const denominator = extents.reduce((sum, n) => sum + n * n, 0);
  const scale = extents.reduce((sum, n, i) => sum + n * original[i], 0) / denominator;
  if (!Number.isFinite(scale) || scale <= 0 || Math.max(si.right - si.left, si.bottom - si.top) < 5)
    return null;
  const tolerance = Math.max(3, Math.min(8, Math.max(saved.width, saved.height) * 0.004));
  if (extents.some((n, i) => Math.abs(n * scale - original[i]) > tolerance)) return null;
  const frame = { left: 0, top: 0, right: saved.width / scale, bottom: saved.height / scale };
  if (!sameShape(saved, frame, current, world) || !sameShape(current, world, saved, frame))
    return null;
  return frame;
}

function sameShape(source, fromFrame, dest, toFrame) {
  let hits = 0,
    samples = 0,
    inkCount = 0;
  const { left, top, right, bottom } = source.ink;
  const step = Math.max(1, Math.floor(((right - left) * (bottom - top)) / 42000));
  const sx = (fromFrame.right - fromFrame.left) / source.width,
    sy = (fromFrame.bottom - fromFrame.top) / source.height;
  const tx = dest.width / (toFrame.right - toFrame.left),
    ty = dest.height / (toFrame.bottom - toFrame.top);
  const radius = Math.max(1, Math.min(5, Math.ceil(Math.max(sx * tx, sy * ty) * 1.5)));
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      if (!isInk(source.data, (y * source.width + x) * 4) || inkCount++ % step) continue;
      samples++;
      const cx = Math.round((fromFrame.left + (x + 0.5) * sx - toFrame.left) * tx - 0.5);
      const cy = Math.round((fromFrame.top + (y + 0.5) * sy - toFrame.top) * ty - 0.5);
      let matched = false;
      for (
        let j = Math.max(0, cy - radius);
        !matched && j <= Math.min(dest.height - 1, cy + radius);
        j++
      )
        for (let i = Math.max(0, cx - radius); i <= Math.min(dest.width - 1, cx + radius); i++)
          if (isInk(dest.data, (j * dest.width + i) * 4)) {
            matched = true;
            break;
          }
      if (matched) hits++;
    }
  return samples >= 5 && hits / samples >= 0.97;
}

function intersects(a, b, pad = 0) {
  return (
    a &&
    b &&
    a.right + pad >= b.left &&
    b.right + pad >= a.left &&
    a.bottom + pad >= b.top &&
    b.bottom + pad >= a.top
  );
}

export function verifiedInkLocation(guide, a, b, idA, idB) {
  if (!guide) return null;
  const left = a && guide.locateInk(a),
    right = b && guide.locateInk(b);
  const bands = guide.inkBands || [];
  const row =
    Number.isInteger(idA) && idA > 0 && idA === idB && bands.find((item) => item.id === idA);
  if (row) {
    // If an actual ink box contradicts the row voted for, do not assign it.
    if ((left && !intersects(left, row.bounds)) || (right && !intersects(right, row.bounds)))
      return null;
    if (left && right && intersects(left, right, 12)) {
      const clip = {
        left: Math.max(row.bounds.left, right.left),
        top: Math.max(row.bounds.top, right.top),
        right: Math.min(row.bounds.right, right.right),
        bottom: Math.min(row.bounds.bottom, right.bottom),
      };
      if (clip.right > clip.left && clip.bottom > clip.top)
        return guide.locateInk(clip) ?? row.bounds;
    }
    return row.bounds;
  }
  if (idA > 0 && idB > 0 && idA !== idB) return null;
  return left && right && intersects(left, right, 12) ? right : null;
}
