const DEG = Math.PI / 180;

function line(ctx, x1, y1, x2, y2) {
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
}

function engrave(ctx, path, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

function graphPaper(ctx, w, h) {
  const gridInk = ctx.createLinearGradient(0, 0, w, 0);
  gridInk.addColorStop(0, 'rgba(195,214,175,0)');
  gridInk.addColorStop(0.43, 'rgba(195,214,175,.12)');
  gridInk.addColorStop(1, 'rgba(195,214,175,.19)');
  ctx.strokeStyle = gridInk;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  for (let x = w % 16; x <= w; x += 16) line(ctx, x, 0, x, h);
  for (let y = (h / 2) % 16; y <= h; y += 16) line(ctx, 0, y, w, y);
  ctx.stroke();
}

function protractor(ctx) {
  ctx.save();
  ctx.translate(135, 111);
  ctx.rotate(21 * DEG);
  const radius = 91;
  const shape = new Path2D();
  shape.arc(0, 0, radius, Math.PI, Math.PI * 2);
  shape.lineTo(radius, 7);
  shape.lineTo(-radius, 7);
  shape.closePath();
  shape.moveTo(-53, -6);
  shape.arc(0, -6, 53, Math.PI, Math.PI * 2);
  shape.closePath();
  const glass = ctx.createLinearGradient(-72, -78, 55, 9);
  glass.addColorStop(0, 'rgba(183,214,177,.36)');
  glass.addColorStop(0.48, 'rgba(152,190,154,.17)');
  glass.addColorStop(1, 'rgba(176,208,166,.3)');
  ctx.fillStyle = glass;
  ctx.fill(shape, 'evenodd');
  engrave(ctx, shape, 'rgba(195,220,182,.87)', 1.25);
  const scales = new Path2D();
  for (const r of [88.4, 73, 64]) {
    scales.moveTo(-r, 0);
    scales.arc(0, 0, r, Math.PI, Math.PI * 2);
  }
  line(scales, -88, 0, 88, 0);
  line(scales, -90, 4.5, 90, 4.5);
  engrave(ctx, scales, 'rgba(194,218,176,.58)', 0.6);
  const ticks = new Path2D();
  for (let degree = 0; degree <= 180; degree++) {
    const a = -degree * DEG;
    const len = degree % 10 === 0 ? 10 : degree % 5 === 0 ? 7 : 3;
    const x = Math.cos(a),
      y = Math.sin(a);
    line(ticks, x * 88.4, y * 88.4, x * (88.4 - len), y * (88.4 - len));
    if (degree % 5 === 0) line(ticks, x * 64, y * 64, x * 66, y * 66);
  }
  engrave(ctx, ticks, 'rgba(210,227,193,.95)', 0.65);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '5px Arial, sans-serif';
  ctx.fillStyle = '#d4e0c3';
  for (let degree = 10; degree < 180; degree += 10) {
    const a = -degree * DEG;
    ctx.save();
    ctx.translate(76.1 * Math.cos(a), 76.1 * Math.sin(a));
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(String(degree), 0, 0);
    ctx.restore();
  }
  const center = new Path2D();
  center.arc(0, 0, 3, 0, 2 * Math.PI);
  line(center, 0, -7, 0, 6);
  line(center, -7, 0, 7, 0);
  engrave(ctx, center, '#c7dabc', 0.85);
  ctx.restore();
}

function setSquare(ctx) {
  ctx.save();
  ctx.translate(52, 150);
  ctx.rotate(-10.5 * DEG);
  ctx.lineJoin = 'round';
  const frame = new Path2D();
  frame.moveTo(0, 0);
  frame.lineTo(192, 0);
  frame.lineTo(192, -109);
  frame.closePath();
  frame.moveTo(60, -14);
  frame.lineTo(177, -14);
  frame.lineTo(177, -80);
  frame.closePath();
  ctx.save();
  ctx.translate(0.9, 2.1);
  engrave(ctx, frame, 'rgba(21,38,27,.6)', 2.4);
  ctx.restore();
  const amber = ctx.createLinearGradient(55, 0, 185, -95);
  amber.addColorStop(0, 'rgba(212,165,76,.64)');
  amber.addColorStop(0.32, 'rgba(239,209,131,.75)');
  amber.addColorStop(0.58, 'rgba(210,170,87,.73)');
  amber.addColorStop(1, 'rgba(244,217,150,.82)');
  ctx.fillStyle = amber;
  ctx.fill(frame, 'evenodd');
  engrave(ctx, frame, '#ecd28a', 1.3);

  const bevel = new Path2D();
  line(bevel, 7, -1.4, 190.4, -1.4);
  line(bevel, 190.4, -1.4, 190.4, -105.6);
  line(bevel, 8, -2.6, 188.5, -105);
  line(bevel, 56, -12.7, 178.6, -12.7);
  line(bevel, 178.6, -12.7, 178.6, -82.5);
  engrave(ctx, bevel, 'rgba(118,89,39,.78)', 0.7);

  const marks = new Path2D();
  for (let i = 0; i <= 66; i++) {
    const x = 16 + 2.56 * i;
    const length = i % 10 === 0 ? 7.3 : i % 5 === 0 ? 5.2 : 2.8;
    line(marks, x, -1.8, x, -1.8 - length);
  }
  for (let i = 0; i <= 36; i++) {
    const y = -4.5 - 2.56 * i;
    const length = i % 10 === 0 ? 7 : i % 5 === 0 ? 5 : 2.6;
    line(marks, 190.3, y, 190.3 - length, y);
  }
  engrave(ctx, marks, 'rgba(83,66,33,.96)', 0.8);
  ctx.fillStyle = 'rgba(72,58,30,.96)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '5.6px Arial, sans-serif';
  for (let i = 1; i <= 6; i++) ctx.fillText(String(i), 16 + 25.6 * i, -10.9);
  ctx.restore();
}

export function drawGeometry(canvas) {
  const ctx = canvas.getContext('2d');
  function render() {
    const { width, height } = canvas.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    graphPaper(ctx, width, height);
    // Narrow cards show a detail of the instruments at their right edge.
    const scale = Math.min(height / 170, width / (width < 140 ? 155 : 249));
    ctx.save();
    ctx.translate(width - 249 * scale, (height - 166 * scale) / 2);
    ctx.scale(scale, scale);
    protractor(ctx);
    setSquare(ctx);
    ctx.restore();
    if (width < 140) {
      const margin = ctx.createLinearGradient(0, 0, width * 0.23, 0);
      margin.addColorStop(0, 'transparent');
      margin.addColorStop(1, '#000');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = margin;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  const observer = new ResizeObserver(render);
  observer.observe(canvas);
  render();
  return () => observer.disconnect();
}
