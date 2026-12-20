const canvas = document.getElementById('scene');
const context = canvas.getContext('2d');
const stars = Array.from({ length: 190 }, () => ({
  x: Math.random(),
  y: Math.random(),
  size: 0.5 + Math.random() * 1.8,
  speed: 0.3 + Math.random() * 1.2,
  phase: Math.random() * Math.PI * 2
}));
let width = 1;
let height = 1;

function resize() {
  const bounds = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  width = Math.max(1, bounds.width);
  height = Math.max(1, bounds.height);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawBackground() {
  const gradient = context.createRadialGradient(
    width * 0.68,
    height * 0.28,
    0,
    width * 0.55,
    height * 0.45,
    Math.max(width, height) * 0.85
  );
  gradient.addColorStop(0, '#17153d');
  gradient.addColorStop(0.42, '#0b1029');
  gradient.addColorStop(1, '#03050c');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}

function drawStars(time) {
  for (const star of stars) {
    const y = ((star.y + time * 0.000004 * star.speed) % 1) * height;
    const x = star.x * width + Math.sin(time * 0.00012 + star.phase) * 5;
    const alpha = 0.35 + (Math.sin(time * 0.001 + star.phase) + 1) * 0.25;
    context.beginPath();
    context.arc(x, y, star.size, 0, Math.PI * 2);
    context.fillStyle = `rgba(191, 219, 254, ${alpha})`;
    context.fill();
  }
}

function drawGrid(time) {
  const horizon = height * 0.58;
  const vanishingX = width * 0.5;
  context.save();
  context.lineWidth = 1;
  context.strokeStyle = 'rgba(34, 211, 238, 0.13)';
  for (let index = -12; index <= 12; index += 1) {
    context.beginPath();
    context.moveTo(vanishingX, horizon);
    context.lineTo(vanishingX + index * width * 0.11, height);
    context.stroke();
  }
  for (let index = 0; index < 18; index += 1) {
    const progress = ((index / 18) + time * 0.000025) % 1;
    const y = horizon + progress * progress * (height - horizon);
    context.globalAlpha = progress * 0.55;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
  context.restore();
}

function drawPlanet(time) {
  const radius = Math.min(width, height) * 0.15;
  const x = width * 0.72;
  const y = height * 0.31 + Math.sin(time * 0.0004) * 5;

  context.save();
  context.translate(x, y);
  context.rotate(-0.24);
  context.scale(1, 0.3);
  context.beginPath();
  context.arc(0, 0, radius * 1.48, 0, Math.PI * 2);
  context.strokeStyle = 'rgba(139, 92, 246, 0.48)';
  context.lineWidth = radius * 0.12;
  context.stroke();
  context.beginPath();
  context.arc(0, 0, radius * 1.72, 0, Math.PI * 2);
  context.strokeStyle = 'rgba(34, 211, 238, 0.18)';
  context.lineWidth = radius * 0.035;
  context.stroke();
  context.restore();

  const glow = context.createRadialGradient(x, y, radius * 0.2, x, y, radius * 1.5);
  glow.addColorStop(0, 'rgba(139, 92, 246, 0.24)');
  glow.addColorStop(1, 'rgba(139, 92, 246, 0)');
  context.fillStyle = glow;
  context.beginPath();
  context.arc(x, y, radius * 1.5, 0, Math.PI * 2);
  context.fill();

  const planet = context.createRadialGradient(
    x - radius * 0.38,
    y - radius * 0.42,
    radius * 0.08,
    x,
    y,
    radius
  );
  planet.addColorStop(0, '#c4b5fd');
  planet.addColorStop(0.35, '#7c3aed');
  planet.addColorStop(0.72, '#312e81');
  planet.addColorStop(1, '#0f172a');
  context.fillStyle = planet;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();

  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.clip();
  context.strokeStyle = 'rgba(224, 231, 255, 0.12)';
  context.lineWidth = radius * 0.055;
  for (let index = -2; index <= 2; index += 1) {
    context.beginPath();
    context.ellipse(x, y + index * radius * 0.28, radius * 1.1, radius * 0.16, -0.12, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
}

function drawFrame(time) {
  drawBackground();
  drawStars(time);
  drawGrid(time);
  drawPlanet(time);
  requestAnimationFrame(drawFrame);
}

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(drawFrame);
