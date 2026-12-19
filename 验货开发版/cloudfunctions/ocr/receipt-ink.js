// Cell coverage, normalized for type size and ink contrast. No device or network APIs.
const COLS = 12, ROWS = 16
function inkMap(rgba, dark) {
  const pixels = new Uint8Array(rgba.length >> 2)
  for (let i = 0, j = 0; i < pixels.length; i++, j += 4) {
    pixels[i] = dark ? Math.max(rgba[j],rgba[j+1],rgba[j+2])
                     : 255 - Math.min(rgba[j],rgba[j+1],rgba[j+2])
  }
  return pixels
}
function crop(p, w, left, top, right, bottom, threshold) {
  let l = right, t = bottom, r = left, b = top, peak = 0
  for (let y = top; y < bottom; y++) {
    let off = y*w
    for (let x = left; x < right; x++) {
      const v = p[off+x]
      if (v < threshold) continue
      if (v > peak) peak = v
      if (x < l) l = x
      if (x >= r) r = x+1
      if (y < t) t = y
      if (y >= b) b = y+1
    }
  }
  if (r > l && b > t) return {l,t,r,b,w:r-l,h:b-t,peak}
}
function vector(p, stride, box) {
  // Average four subpixel samples in each cell. Use soft edges on small text.
  const {w,h,l,t,peak} = box
  const a = new Uint8Array(COLS * ROWS)
  for (let y = 0, i = 0; y < ROWS; y++) {
    const j = stride*(t+Math.floor((y+.25)*h/ROWS))
    const k = stride*(t+Math.floor((y+.75)*h/ROWS))
    for (let x = 0; x < COLS; x++) {
      const s = l+Math.floor((x+.25)*w/COLS)
      const u = l+Math.floor((x+.75)*w/COLS)
      const v = (p[j+s]+p[j+u]+p[k+s]+p[k+u])/peak
      a[i++] = Math.max(0,Math.min(7,Math.round((v-.4)*2.2)))
    }
  }
  return a
}
module.exports = {inkMap, crop, vector}
