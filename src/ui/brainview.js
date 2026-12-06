// Live view of one creature's neural network: senses on the left, hidden
// neurons in the middle, muscles on the right. Nodes light up with their
// current activation; connections are coloured by sign and weighted by size.

export class BrainView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  draw(sim) {
    const { canvas, ctx } = this;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    const W = Math.max(10, r.width);
    const H = Math.max(10, r.height);
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!sim) return;
    const br = sim.brain;
    const nJ = sim.joints.length;
    const nB = sim.bones.length;
    const inLabels = ['clock', 'clock', ...Array.from({ length: nJ }, (_, i) => `angle ${i + 1}`),
      ...Array.from({ length: nB }, (_, i) => `touch ${i + 1}`), 'tilt', 'spin', 'vel x', 'vel y'];
    const groupColor = (i) => (i < 2 ? '#c792ea' : i < 2 + nJ ? '#7fd1ff' : i < 2 + nJ + nB ? '#9be37b' : '#ffcf70');

    const padT = 22;
    const padB = 8;
    const colX = [62, W * 0.5 + 10, W - 52];
    const ys = (n) => Array.from({ length: n }, (_, i) => padT + ((i + 0.5) / n) * (H - padT - padB));
    const yIn = ys(br.nIn);
    const yHid = ys(br.nHidden);
    const yOut = ys(br.nOut);
    const w = br.w;

    ctx.font = '600 10px "Space Grotesk", system-ui, sans-serif';
    ctx.fillStyle = '#8b97b0';
    ctx.textAlign = 'center';
    ctx.fillText('SENSES', colX[0] - 18, 12);
    ctx.fillText('NEURONS', colX[1], 12);
    ctx.fillText('MUSCLES', colX[2] + 8, 12);

    // edges, input->hidden: brighter when the signal flowing through is strong
    let k = 0;
    ctx.lineWidth = 1;
    for (let h = 0; h < br.nHidden; h++) {
      for (let i = 0; i < br.nIn; i++) {
        const wt = w[k++];
        const flow = Math.abs(wt * br.inputs[i]);
        if (flow < 0.12) continue;
        ctx.strokeStyle = wt > 0 ? `rgba(255,181,71,${Math.min(0.85, flow * 0.35)})` : `rgba(94,170,255,${Math.min(0.85, flow * 0.35)})`;
        ctx.beginPath();
        ctx.moveTo(colX[0], yIn[i]);
        ctx.lineTo(colX[1], yHid[h]);
        ctx.stroke();
      }
      k++; // bias
    }
    for (let o = 0; o < br.nOut; o++) {
      for (let h = 0; h < br.nHidden; h++) {
        const wt = w[k++];
        const flow = Math.abs(wt * br.hidden[h]);
        if (flow < 0.1) continue;
        ctx.lineWidth = Math.min(3, 0.5 + flow);
        ctx.strokeStyle = wt > 0 ? `rgba(255,181,71,${Math.min(0.9, flow * 0.4)})` : `rgba(94,170,255,${Math.min(0.9, flow * 0.4)})`;
        ctx.beginPath();
        ctx.moveTo(colX[1], yHid[h]);
        ctx.lineTo(colX[2], yOut[o]);
        ctx.stroke();
      }
      k++;
    }

    const node = (x, y, v, rad, ring) => {
      const a = Math.max(-1, Math.min(1, v));
      ctx.fillStyle = a >= 0 ? `rgba(255,181,71,${0.15 + a * 0.85})` : `rgba(94,170,255,${0.15 - a * 0.85})`;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ring;
      ctx.lineWidth = 1;
      ctx.stroke();
    };
    const rIn = Math.max(2.5, Math.min(6, (H - padT) / br.nIn / 2.6));
    ctx.textAlign = 'right';
    ctx.font = `${Math.max(8, Math.min(10, rIn * 2))}px "JetBrains Mono", monospace`;
    for (let i = 0; i < br.nIn; i++) {
      node(colX[0], yIn[i], br.inputs[i], rIn, groupColor(i));
      if (rIn >= 3.2 || i % 2 === 0) {
        ctx.fillStyle = groupColor(i);
        ctx.fillText(inLabels[i], colX[0] - rIn - 4, yIn[i] + 3);
      }
    }
    for (let h = 0; h < br.nHidden; h++) node(colX[1], yHid[h], br.hidden[h], 6, '#3a4766');
    ctx.textAlign = 'left';
    for (let o = 0; o < br.nOut; o++) {
      node(colX[2], yOut[o], br.outputs[o], 7, '#e9edf5');
      ctx.fillStyle = '#e9edf5';
      ctx.fillText(`M${o + 1}`, colX[2] + 11, yOut[o] + 3);
      // little gauge of the commanded joint angle
      const v = br.outputs[o];
      ctx.fillStyle = '#2a3550';
      ctx.fillRect(colX[2] + 30, yOut[o] - 2, 18, 4);
      ctx.fillStyle = v >= 0 ? '#ffb547' : '#5eaaff';
      ctx.fillRect(colX[2] + 39, yOut[o] - 2, v * 9, 4);
    }
  }
}
