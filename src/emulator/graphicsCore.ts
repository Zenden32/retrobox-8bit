import {
  DEFAULT_GRAPHICS_MODEL,
  type GraphicsMaskMode,
  type GraphicsModelConfig,
  type GraphicsUpscaleAlgo,
} from './graphicsModel';

export type LegacyVideoMode = 'sharp' | 'hd_smooth' | 'crt' | 'dendy_warm' | 'dmg_green';

const SHARED_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

uniform float uFlipSampleY;

out vec2 vUv;

void main() {
  vUv = vec2(
    aPos.x * 0.5 + 0.5,
    uFlipSampleY > 0.5 ? (0.5 - aPos.y * 0.5) : (aPos.y * 0.5 + 0.5)
  );
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Pass 1: De-Dithering Detector + Multi-Directional 5x5 Edge Reconstruction Model (xBR-Edge / ScaleFX HD / Sharp-Bilinear)
const PASS1_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uSrcTex;
uniform vec2 uSrcSize;
uniform vec2 uLogicalSize;
uniform vec2 uPassSize;
uniform int uUpscaleAlgo; // 0 = none, 1 = sharp_bilinear, 2 = xbr_edge, 3 = scale_fx_hd
uniform int uDeDither;

in vec2 vUv;
out vec4 fragColor;

vec3 fetchTexel(vec2 logicalCoord) {
  vec2 clamped = clamp(logicalCoord, vec2(0.0), uLogicalSize - 1.0);
  return texture(uSrcTex, (clamped + 0.5) / uLogicalSize).rgb;
}

float colorDiff(vec3 a, vec3 b) {
  vec3 d = a - b;
  // Perceptual YUV-weighted color distance
  float y = abs(dot(d, vec3(0.299, 0.587, 0.114)));
  float u = abs(dot(d, vec3(-0.14713, -0.28886, 0.436)));
  float v = abs(dot(d, vec3(0.615, -0.51499, -0.10001)));
  return y * 1.45 + u * 0.7 + v * 0.85;
}

bool eqCol(vec3 a, vec3 b, float thresh) {
  return colorDiff(a, b) < thresh;
}

// Smart checkerboard & vertical stripe de-dithering (Sega Mega Drive / SNES transparency & shading)
vec3 sampleDeDithered(vec2 i) {
  vec3 C = fetchTexel(i);
  if (uDeDither == 0) return C;

  vec3 N = fetchTexel(i + vec2(0.0, -1.0));
  vec3 S = fetchTexel(i + vec2(0.0, 1.0));
  vec3 W = fetchTexel(i + vec2(-1.0, 0.0));
  vec3 E = fetchTexel(i + vec2(1.0, 0.0));
  vec3 NW = fetchTexel(i + vec2(-1.0, -1.0));
  vec3 NE = fetchTexel(i + vec2(1.0, -1.0));
  vec3 SW = fetchTexel(i + vec2(-1.0, 1.0));
  vec3 SE = fetchTexel(i + vec2(1.0, 1.0));

  float th = 0.14;
  float diff = max(colorDiff(C, W), colorDiff(C, E));
  if (diff < 0.04 || diff > 0.72) return C;

  // Checkerboard: N == S == W == E, and diagonals match C
  bool crossMatch = eqCol(N, S, th) && eqCol(W, E, th) && eqCol(N, W, th);
  bool diagMatch = eqCol(C, NW, th) && eqCol(C, NE, th) && eqCol(C, SW, th) && eqCol(C, SE, th);
  if (crossMatch && diagMatch && !eqCol(C, N, 0.05)) {
    return mix(C, (N + S + W + E) * 0.25, 0.5);
  }

  // Horizontal alternating vertical bars (common on Sega Genesis waterfalls/shadows)
  bool hAlternating = eqCol(W, E, th) && !eqCol(C, W, 0.06) && eqCol(C, N, th) && eqCol(C, S, th);
  if (hAlternating && eqCol(NW, W, th) && eqCol(SW, W, th)) {
    return mix(C, (W + E) * 0.5, 0.48);
  }

  return C;
}

vec3 sampleSharpBilinear(vec2 uv) {
  vec2 texel = uv * uLogicalSize - 0.5;
  vec2 i = floor(texel);
  vec2 f = texel - i;
  vec2 invScale = max(uLogicalSize / max(uPassSize, vec2(1.0)), vec2(0.0005));
  vec2 w = clamp((f - 0.5) / invScale + 0.5, 0.0, 1.0);
  if (uDeDither == 0) {
    return texture(uSrcTex, (i + w + 0.5) / uLogicalSize).rgb;
  }
  vec3 c00 = sampleDeDithered(i);
  vec3 c10 = sampleDeDithered(i + vec2(1.0, 0.0));
  vec3 c01 = sampleDeDithered(i + vec2(0.0, 1.0));
  vec3 c11 = sampleDeDithered(i + vec2(1.0, 1.0));
  return mix(mix(c00, c10, w.x), mix(c01, c11, w.x), w.y);
}

// 5x5 Directional Edge Reconstruction Kernel (xBR-Edge / ScaleFX-inspired)
vec3 sampleXbrEdge(vec2 uv, bool ultraSmooth) {
  vec2 pos = uv * uLogicalSize;
  vec2 i = floor(pos);
  vec2 f = fract(pos) - 0.5; // [-0.5, +0.5]

  vec3 E  = sampleDeDithered(i);
  vec3 B  = sampleDeDithered(i + vec2( 0.0, -1.0));
  vec3 H  = sampleDeDithered(i + vec2( 0.0,  1.0));
  vec3 D  = sampleDeDithered(i + vec2(-1.0,  0.0));
  vec3 F  = sampleDeDithered(i + vec2( 1.0,  0.0));
  vec3 A  = sampleDeDithered(i + vec2(-1.0, -1.0));
  vec3 C  = sampleDeDithered(i + vec2( 1.0, -1.0));
  vec3 G  = sampleDeDithered(i + vec2(-1.0,  1.0));
  vec3 I  = sampleDeDithered(i + vec2( 1.0,  1.0));

  // Extended 5x5 taps for shallow slope detection (2:1 edges)
  vec3 B1 = sampleDeDithered(i + vec2( 0.0, -2.0));
  vec3 H5 = sampleDeDithered(i + vec2( 0.0,  2.0));
  vec3 D0 = sampleDeDithered(i + vec2(-2.0,  0.0));
  vec3 F4 = sampleDeDithered(i + vec2( 2.0,  0.0));

  float th = ultraSmooth ? 0.22 : 0.16;
  vec3 outCol = E;

  // Compute directional corner weights using xBR-style edge continuity
  float d_BF = colorDiff(B, F);
  float d_BD = colorDiff(B, D);
  float d_HF = colorDiff(H, F);
  float d_HD = colorDiff(H, D);
  float d_BH = colorDiff(B, H);
  float d_DF = colorDiff(D, F);

  // Preserve 1px isolated dots or horizontal/vertical thin lines
  bool allowSE = d_HF < th && d_BH > th * 0.65 && d_DF > th * 0.65 && colorDiff(E, H) > 0.07 && colorDiff(E, F) > 0.07;
  bool allowSW = d_HD < th && d_BH > th * 0.65 && d_DF > th * 0.65 && colorDiff(E, H) > 0.07 && colorDiff(E, D) > 0.07;
  bool allowNE = d_BF < th && d_BH > th * 0.65 && d_DF > th * 0.65 && colorDiff(E, B) > 0.07 && colorDiff(E, F) > 0.07;
  bool allowNW = d_BD < th && d_BH > th * 0.65 && d_DF > th * 0.65 && colorDiff(E, B) > 0.07 && colorDiff(E, D) > 0.07;

  // Extra 5x5 shallow-angle slope detection (prevents breaking 1px outlines)
  if (allowSE && (!eqCol(E, I, 0.14) || (eqCol(F, H5, th) && eqCol(H, F4, th)) || !eqCol(E, G, 0.12) || !eqCol(E, C, 0.12))) {
    float slope = f.x + f.y;
    if (eqCol(H, F4, th) && !eqCol(F, H5, th)) slope = f.x * 0.65 + f.y * 1.15;
    if (eqCol(F, H5, th) && !eqCol(H, F4, th)) slope = f.x * 1.15 + f.y * 0.65;
    float w = smoothstep(ultraSmooth ? -0.05 : 0.02, 0.48, slope);
    vec3 blendTarget = mix(H, F, 0.5);
    outCol = mix(outCol, blendTarget, w * (ultraSmooth ? 0.94 : 0.88));
  }
  if (allowSW && (!eqCol(E, G, 0.14) || (eqCol(D, H5, th) && eqCol(H, D0, th)) || !eqCol(E, I, 0.12) || !eqCol(E, A, 0.12))) {
    float slope = -f.x + f.y;
    if (eqCol(H, D0, th) && !eqCol(D, H5, th)) slope = -f.x * 0.65 + f.y * 1.15;
    if (eqCol(D, H5, th) && !eqCol(H, D0, th)) slope = -f.x * 1.15 + f.y * 0.65;
    float w = smoothstep(ultraSmooth ? -0.05 : 0.02, 0.48, slope);
    vec3 blendTarget = mix(H, D, 0.5);
    outCol = mix(outCol, blendTarget, w * (ultraSmooth ? 0.94 : 0.88));
  }
  if (allowNE && (!eqCol(E, C, 0.14) || (eqCol(F, B1, th) && eqCol(B, F4, th)) || !eqCol(E, A, 0.12) || !eqCol(E, I, 0.12))) {
    float slope = f.x - f.y;
    if (eqCol(B, F4, th) && !eqCol(F, B1, th)) slope = f.x * 0.65 - f.y * 1.15;
    if (eqCol(F, B1, th) && !eqCol(B, F4, th)) slope = f.x * 1.15 - f.y * 0.65;
    float w = smoothstep(ultraSmooth ? -0.05 : 0.02, 0.48, slope);
    vec3 blendTarget = mix(B, F, 0.5);
    outCol = mix(outCol, blendTarget, w * (ultraSmooth ? 0.94 : 0.88));
  }
  if (allowNW && (!eqCol(E, A, 0.14) || (eqCol(D, B1, th) && eqCol(B, D0, th)) || !eqCol(E, C, 0.12) || !eqCol(E, G, 0.12))) {
    float slope = -f.x - f.y;
    if (eqCol(B, D0, th) && !eqCol(D, B1, th)) slope = -f.x * 0.65 - f.y * 1.15;
    if (eqCol(D, B1, th) && !eqCol(B, D0, th)) slope = -f.x * 1.15 - f.y * 0.65;
    float w = smoothstep(ultraSmooth ? -0.05 : 0.02, 0.48, slope);
    vec3 blendTarget = mix(B, D, 0.5);
    outCol = mix(outCol, blendTarget, w * (ultraSmooth ? 0.94 : 0.88));
  }

  if (ultraSmooth) {
    // Subtle anti-ringing soft gradient blend between smooth adjacent tones (ScaleFX-like)
    vec3 localAvg = (E * 4.0 + B + H + D + F) / 8.0;
    float maxDiff = max(max(colorDiff(E, B), colorDiff(E, H)), max(colorDiff(E, D), colorDiff(E, F)));
    if (maxDiff < 0.18) {
      outCol = mix(outCol, localAvg, 0.22);
    }
  }

  return clamp(outCol, 0.0, 1.0);
}

// VectorEdge 4x: structure-tensor guided subpixel coverage reconstruction.
// Estimates the local edge normal from a 3x3 structure tensor, models the boundary
// between the center pixel and the dominant opposing color cluster as an analytic
// line, and evaluates anti-aliased coverage per subpixel without overshoot.
vec3 sampleVectorEdge(vec2 uv) {
  vec2 pos = uv * uLogicalSize;
  vec2 i = floor(pos);
  vec2 f = fract(pos) - 0.5;

  vec3 E = fetchTexel(i);
  vec3 B = fetchTexel(i + vec2(0.0, -1.0));
  vec3 H = fetchTexel(i + vec2(0.0, 1.0));
  vec3 D = fetchTexel(i + vec2(-1.0, 0.0));
  vec3 F = fetchTexel(i + vec2(1.0, 0.0));
  vec3 A = fetchTexel(i + vec2(-1.0, -1.0));
  vec3 C = fetchTexel(i + vec2(1.0, -1.0));
  vec3 G = fetchTexel(i + vec2(-1.0, 1.0));
  vec3 I = fetchTexel(i + vec2(1.0, 1.0));

  vec3 Ec = sampleDeDithered(i);

  // Perceptual luma for the structure tensor.
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float lA = dot(A, LUMA);
  float lB = dot(B, LUMA);
  float lC = dot(C, LUMA);
  float lD = dot(D, LUMA);
  float lF = dot(F, LUMA);
  float lG = dot(G, LUMA);
  float lH = dot(H, LUMA);
  float lI = dot(I, LUMA);

  // Structure tensor from four directional gradients over the 3x3 window.
  float gx0 = lC - lA;
  float gx1 = lF - lD;
  float gx2 = lI - lG;
  float gy0 = lG - lA;
  float gy1 = lH - lB;
  float gy2 = lI - lC;

  float jxx = gx0 * gx0 + gx1 * gx1 + gx2 * gx2;
  float jyy = gy0 * gy0 + gy1 * gy1 + gy2 * gy2;
  float jxy = gx0 * gy0 + gx1 * gy1 + gx2 * gy2;
  float trace = jxx + jyy;

  if (trace < 0.0035) return Ec; // flat area: exact source pixel

  float coherence = sqrt(max(0.0, (jxx - jyy) * (jxx - jyy) + 4.0 * jxy * jxy)) / max(trace, 1e-5);
  float theta = 0.5 * atan(2.0 * jxy, jxx - jyy);
  vec2 n = vec2(cos(theta), sin(theta));

  // Eight neighbors with their offsets (x right, y down).
  vec2 offs[8] = vec2[8](
    vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
    vec2(1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(-1.0, -1.0)
  );
  vec3 cols[8] = vec3[8](F, D, H, B, I, G, C, A);

  // Thin-feature guard: keep 1px dots, line ends and straight 1px lines crisp.
  bool sameW = colorDiff(E, D) < 0.10;
  bool sameE = colorDiff(E, F) < 0.10;
  bool sameN = colorDiff(E, B) < 0.10;
  bool sameS = colorDiff(E, H) < 0.10;
  int axisSame = int(sameW) + int(sameE) + int(sameN) + int(sameS);
  if (axisSame == 0 || axisSame == 1) return Ec;
  if (axisSame == 2 && ((sameW && sameE) || (sameN && sameS))) return Ec;

  // Preserve raw checkerboard dithering when de-dither is off.
  if (uDeDither == 0) {
    bool diagSame = colorDiff(E, A) < 0.09 && colorDiff(E, C) < 0.09 &&
                    colorDiff(E, G) < 0.09 && colorDiff(E, I) < 0.09;
    bool axisPeer = colorDiff(B, H) < 0.09 && colorDiff(D, F) < 0.09 && colorDiff(B, D) < 0.09;
    if (diagSame && axisPeer && !sameN && !sameS) return Ec;
  }

  // Dominant opposing neighbor along the estimated normal.
  int seedIdx = 0;
  float seedScore = -1.0;
  float seedProj = 0.0;
  for (int k = 0; k < 8; k++) {
    float proj = dot(offs[k], n);
    float diff = colorDiff(E, cols[k]);
    float score = abs(proj) * diff;
    if (score > seedScore) {
      seedScore = score;
      seedIdx = k;
      seedProj = proj;
    }
  }
  if (seedScore < 0.02) return Ec;

  vec3 X = cols[seedIdx];
  if (seedProj < 0.0) n = -n;
  if (colorDiff(E, X) < 0.06) return Ec;

  // Refine the boundary distance as the weighted midpoint between the center
  // pixel and the opposing color cluster, and count cluster support.
  float edgeDist = 0.0;
  float edgeWeight = 0.0;
  float eCount = 0.0;
  float xCount = 0.0;
  for (int k = 0; k < 8; k++) {
    float dE = colorDiff(E, cols[k]);
    float dX = colorDiff(X, cols[k]);
    if (dE < 0.10) {
      eCount += 1.0;
    } else if (dX < 0.14) {
      xCount += 1.0;
      float proj = dot(offs[k], n);
      if (proj > 0.2) {
        edgeDist += 0.5 * proj * proj;
        edgeWeight += proj;
      }
    }
  }
  if (edgeWeight > 0.0) {
    edgeDist /= edgeWeight;
  } else {
    edgeDist = 0.5 * max(dot(offs[seedIdx], n), 0.5);
  }

  // Average the opposing cluster for cleaner color transitions.
  vec3 xAvg = vec3(0.0);
  float xSum = 0.0;
  for (int k = 0; k < 8; k++) {
    float proj = dot(offs[k], n);
    if (proj > 0.2 && colorDiff(X, cols[k]) < 0.14) {
      xAvg += cols[k] * proj;
      xSum += proj;
    }
  }
  if (xSum > 0.0) {
    X = uDeDither == 1 ? sampleDeDithered(i + offs[seedIdx]) : (xAvg / xSum);
  }

  // Cluster coherence suppresses busy, multi-color and noisy neighborhoods.
  float cluster = (eCount + xCount) / 8.0;
  float strength = smoothstep(0.45, 0.85, cluster) * smoothstep(0.12, 0.5, coherence);
  if (strength <= 0.001) return Ec;

  float width = mix(0.20, 0.12, coherence);
  float dist = edgeDist - dot(f, n);
  float coverage = smoothstep(-width, width, dist);
  vec3 blended = mix(X, Ec, coverage);
  return clamp(mix(Ec, blended, strength), 0.0, 1.0);
}

void main() {
  vec3 col;
  if (uUpscaleAlgo == 4) {
    col = sampleVectorEdge(vUv);
  } else if (uUpscaleAlgo == 3) {
    col = sampleXbrEdge(vUv, true);
  } else if (uUpscaleAlgo == 2) {
    col = sampleXbrEdge(vUv, false);
  } else if (uUpscaleAlgo == 1) {
    col = sampleSharpBilinear(vUv);
  } else {
    vec2 i = floor(vUv * uLogicalSize);
    col = sampleDeDithered(i);
  }
  fragColor = vec4(col, 1.0);
}
`;

// Pass 2: CAS Sharpening + Phosphor Bloom/Halation + Vibrance Remaster + Scanlines + CRT/LCD Mask
const PASS2_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uPass1Tex;
uniform vec2 uSrcSize;
uniform vec2 uLogicalSize;
uniform vec2 uPass1Size;
uniform vec2 uOutputSize;
uniform float uEdgeSharpness;
uniform float uColorBoost;
uniform float uBloomIntensity;
uniform float uScanlines;
uniform int uCrtMask;     // 0 = none, 1 = aperture grille, 2 = lcd grid
uniform int uPaletteMode; // 0 = normal, 1 = dmg_green, 2 = dendy_warm

in vec2 vUv;
out vec4 fragColor;

vec3 applyCas(vec2 uv) {
  vec3 c = texture(uPass1Tex, uv).rgb;
  if (uEdgeSharpness <= 0.01) return c;

  vec2 px = 1.0 / max(uPass1Size, vec2(1.0));
  vec3 n = texture(uPass1Tex, uv + vec2(0.0, -px.y)).rgb;
  vec3 s = texture(uPass1Tex, uv + vec2(0.0,  px.y)).rgb;
  vec3 w = texture(uPass1Tex, uv + vec2(-px.x, 0.0)).rgb;
  vec3 e = texture(uPass1Tex, uv + vec2( px.x, 0.0)).rgb;

  vec3 minRgb = min(c, min(min(n, s), min(w, e)));
  vec3 maxRgb = max(c, max(max(n, s), max(w, e)));

  // AMD FidelityFX CAS-inspired adaptive negative lobe (zero ringing)
  vec3 amp = clamp(min(minRgb, 1.0 - maxRgb) / max(maxRgb, vec3(0.001)), 0.0, 1.0);
  amp = sqrt(amp);
  float peak = -1.0 / mix(8.0, 5.0, clamp(uEdgeSharpness, 0.0, 1.0));
  vec3 weight = amp * peak;

  vec3 sharpened = (c + (n + s + w + e) * weight) / (1.0 + 4.0 * weight);
  return mix(c, clamp(sharpened, 0.0, 1.0), clamp(uEdgeSharpness, 0.0, 1.0));
}

vec3 applyVibranceAndContrast(vec3 col, float boost) {
  if (boost <= 0.005) return col;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = maxC - minC;

  // Perceptual vibrance: lifts muted colors cleanly without clipping neon primaries
  float vibAmt = boost * 0.62 * (1.0 - sat * 0.65);
  col = mix(vec3(luma), col, 1.0 + vibAmt);

  // Subtle S-curve contrast boost
  float contrast = 1.0 + boost * 0.12;
  col = (col - 0.5) * contrast + 0.5;
  return clamp(col, 0.0, 1.0);
}

void main() {
  vec3 col = applyCas(vUv);

  // Bright-pass phosphor bloom / halation (anchored to true console pixels)
  if (uBloomIntensity > 0.01) {
    vec2 px = 1.6 / max(uLogicalSize, vec2(1.0));
    vec3 b1 = texture(uPass1Tex, vUv + vec2( px.x, 0.0)).rgb;
    vec3 b2 = texture(uPass1Tex, vUv + vec2(-px.x, 0.0)).rgb;
    vec3 b3 = texture(uPass1Tex, vUv + vec2(0.0,  px.y)).rgb;
    vec3 b4 = texture(uPass1Tex, vUv + vec2(0.0, -px.y)).rgb;
    vec3 b5 = texture(uPass1Tex, vUv + vec2( px.x,  px.y) * 0.7).rgb;
    vec3 b6 = texture(uPass1Tex, vUv + vec2(-px.x,  px.y) * 0.7).rgb;
    vec3 b7 = texture(uPass1Tex, vUv + vec2( px.x, -px.y) * 0.7).rgb;
    vec3 b8 = texture(uPass1Tex, vUv + vec2(-px.x, -px.y) * 0.7).rgb;

    vec3 halo = (b1 + b2 + b3 + b4 + (b5 + b6 + b7 + b8) * 0.75) / 7.0;
    float haloLuma = dot(halo, vec3(0.299, 0.587, 0.114));
    float brightMask = smoothstep(0.42, 0.96, haloLuma);
    col += halo * brightMask * uBloomIntensity * 0.36;
  }

  col = applyVibranceAndContrast(col, uColorBoost);

  // Palette mode adjustments (DMG Green or Warm Dendy NTSC)
  if (uPaletteMode == 1) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 c0 = vec3(0.059, 0.220, 0.059);
    vec3 c1 = vec3(0.188, 0.384, 0.188);
    vec3 c2 = vec3(0.545, 0.675, 0.059);
    vec3 c3 = vec3(0.608, 0.737, 0.059);
    col = lum < 0.22 ? c0 : lum < 0.47 ? c1 : lum < 0.74 ? c2 : c3;
  } else if (uPaletteMode == 2) {
    col = vec3(
      min(1.0, col.r * 1.06 + 0.01),
      min(1.0, col.g * 1.01),
      col.b * 0.92
    );
  }

  // Native-240p-locked scanlines (always locked to true console vertical resolution)
  if (uScanlines > 0.01) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float wave = 0.5 + 0.5 * sin(vUv.y * uLogicalSize.y * 6.2831853 - 1.5707963);
    float darkFloor = mix(1.0 - uScanlines * 0.56, 1.0 - uScanlines * 0.14, luma);
    col *= mix(darkFloor, 1.0 + uScanlines * 0.12, wave);
  }

  // Aperture Grille CRT Mask
  if (uCrtMask == 1 && uOutputSize.x >= uLogicalSize.x * 1.75) {
    float triad = mod(floor(gl_FragCoord.x), 3.0);
    vec3 mask = triad < 0.5
      ? vec3(1.05, 0.95, 0.95)
      : triad < 1.5
        ? vec3(0.95, 1.05, 0.95)
        : vec3(0.95, 0.95, 1.05);
    col *= mask;

    vec2 vigUv = vUv * (1.0 - vUv);
    float vig = clamp(pow(vigUv.x * vigUv.y * 16.0, 0.11), 0.86, 1.0);
    col *= vig;
  } else if (uCrtMask == 2 && uOutputSize.x >= uLogicalSize.x * 1.6) {
    // Handheld IPS / Dot-Matrix LCD pixel boundary grid
    vec2 cell = abs(fract(vUv * uLogicalSize) - 0.5);
    float edge = max(cell.x, cell.y);
    float grid = smoothstep(0.41, 0.5, edge);
    vec3 gridCol = uPaletteMode == 1 ? vec3(0.059, 0.220, 0.059) : col * 0.62;
    col = mix(col, gridCol, grid * 0.24);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function algoToInt(algo: GraphicsUpscaleAlgo): number {
  switch (algo) {
    case 'sharp_bilinear':
      return 1;
    case 'xbr_edge':
      return 2;
    case 'scale_fx_hd':
      return 3;
    case 'vector_edge':
      return 4;
    case 'none':
    default:
      return 0;
  }
}

function maskToInt(mask: GraphicsMaskMode): number {
  switch (mask) {
    case 'aperture':
      return 1;
    case 'lcd_grid':
      return 2;
    case 'none':
    default:
      return 0;
  }
}

export function resolveEffectiveModel(
  model: GraphicsModelConfig,
  legacyMode: LegacyVideoMode
): { config: GraphicsModelConfig; paletteMode: number } {
  const paletteMode = legacyMode === 'dmg_green' ? 1 : legacyMode === 'dendy_warm' ? 2 : 0;

  if (model.enabled && model.preset !== 'off') {
    return { config: model, paletteMode };
  }

  // Classic pipeline when the optional GPU enhancement model is OFF
  switch (legacyMode) {
    case 'hd_smooth':
      return {
        config: {
          enabled: false,
          preset: 'off',
          upscaleAlgo: 'xbr_edge',
          deDither: false,
          edgeSharpness: 0.18,
          colorBoost: 0.08,
          bloomIntensity: 0,
          scanlines: 0,
          crtMask: 'none',
        },
        paletteMode: 0,
      };
    case 'crt':
      return {
        config: {
          enabled: false,
          preset: 'off',
          upscaleAlgo: 'sharp_bilinear',
          deDither: false,
          edgeSharpness: 0,
          colorBoost: 0.1,
          bloomIntensity: 0.22,
          scanlines: 0.55,
          crtMask: 'aperture',
        },
        paletteMode: 0,
      };
    case 'dendy_warm':
      return {
        config: {
          enabled: false,
          preset: 'off',
          upscaleAlgo: 'sharp_bilinear',
          deDither: false,
          edgeSharpness: 0,
          colorBoost: 0.08,
          bloomIntensity: 0,
          scanlines: 0.16,
          crtMask: 'none',
        },
        paletteMode: 2,
      };
    case 'dmg_green':
      return {
        config: {
          enabled: false,
          preset: 'off',
          upscaleAlgo: 'sharp_bilinear',
          deDither: false,
          edgeSharpness: 0,
          colorBoost: 0,
          bloomIntensity: 0,
          scanlines: 0,
          crtMask: 'lcd_grid',
        },
        paletteMode: 1,
      };
    case 'sharp':
    default:
      return {
        config: {
          enabled: false,
          preset: 'off',
          upscaleAlgo: 'sharp_bilinear',
          deDither: false,
          edgeSharpness: 0,
          colorBoost: 0,
          bloomIntensity: 0,
          scanlines: 0,
          crtMask: 'none',
        },
        paletteMode: 0,
      };
  }
}

export class GraphicsEnhancementCore {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;

  private srcTex: WebGLTexture | null = null;
  private pass1Tex: WebGLTexture | null = null;
  private pass1Fbo: WebGLFramebuffer | null = null;

  private prog1: WebGLProgram | null = null;
  private prog2: WebGLProgram | null = null;

  private p1Locs: Record<string, WebGLUniformLocation | null> = {};
  private p2Locs: Record<string, WebGLUniformLocation | null> = {};

  private srcWidth = 256;
  private srcHeight = 240;
  private logicalWidth = 256;
  private logicalHeight = 240;
  private pass1Width = 768;
  private pass1Height = 720;
  private outputWidth = 256;
  private outputHeight = 240;

  private legacyMode: LegacyVideoMode = 'sharp';
  private modelConfig: GraphicsModelConfig = { ...DEFAULT_GRAPHICS_MODEL };
  private contextLost = false;
  private resizeObserver: ResizeObserver | null = null;
  private lastRgbaBytes: Uint8Array | null = null;
  private lastSourceCanvas: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement, initialWidth = 256, initialHeight = 240) {
    this.canvas = canvas;
    this.srcWidth = Math.max(1, initialWidth);
    this.srcHeight = Math.max(1, initialHeight);
    this.logicalWidth = this.srcWidth;
    this.logicalHeight = this.srcHeight;
  }

  init(): boolean {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return false;
    this.gl = gl;

    if (!this.setupPipeline(gl)) {
      this.destroy();
      return false;
    }

    this.syncViewportSize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.syncViewportSize()) {
          this.redraw();
        }
      });
      this.resizeObserver.observe(this.canvas);
    }

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    return true;
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    if (this.gl && this.setupPipeline(this.gl)) {
      this.syncViewportSize();
      this.redraw();
    }
  };

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private buildProgram(gl: WebGL2RenderingContext, fragSrc: string): WebGLProgram | null {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, SHARED_VERTEX_SHADER);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }
    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  private setupPipeline(gl: WebGL2RenderingContext): boolean {
    const prog1 = this.buildProgram(gl, PASS1_FRAGMENT_SHADER);
    const prog2 = this.buildProgram(gl, PASS2_FRAGMENT_SHADER);
    if (!prog1 || !prog2) {
      if (prog1) gl.deleteProgram(prog1);
      if (prog2) gl.deleteProgram(prog2);
      return false;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const srcTex = gl.createTexture();
    const pass1Tex = gl.createTexture();
    const pass1Fbo = gl.createFramebuffer();

    if (!vao || !vbo || !srcTex || !pass1Tex || !pass1Fbo) {
      if (vao) gl.deleteVertexArray(vao);
      if (vbo) gl.deleteBuffer(vbo);
      if (srcTex) gl.deleteTexture(srcTex);
      if (pass1Tex) gl.deleteTexture(pass1Tex);
      if (pass1Fbo) gl.deleteFramebuffer(pass1Fbo);
      gl.deleteProgram(prog1);
      gl.deleteProgram(prog2);
      return false;
    }

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    // Source texture (discrete pixels; linear sampling for sharp-bilinear subpixel shift)
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.srcWidth,
      this.srcHeight,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    this.vao = vao;
    this.vbo = vbo;
    this.srcTex = srcTex;
    this.pass1Tex = pass1Tex;
    this.pass1Fbo = pass1Fbo;
    this.prog1 = prog1;
    this.prog2 = prog2;

    this.p1Locs = {
      uFlipSampleY: gl.getUniformLocation(prog1, 'uFlipSampleY'),
      uSrcTex: gl.getUniformLocation(prog1, 'uSrcTex'),
      uSrcSize: gl.getUniformLocation(prog1, 'uSrcSize'),
      uLogicalSize: gl.getUniformLocation(prog1, 'uLogicalSize'),
      uPassSize: gl.getUniformLocation(prog1, 'uPassSize'),
      uUpscaleAlgo: gl.getUniformLocation(prog1, 'uUpscaleAlgo'),
      uDeDither: gl.getUniformLocation(prog1, 'uDeDither'),
    };
    this.p2Locs = {
      uFlipSampleY: gl.getUniformLocation(prog2, 'uFlipSampleY'),
      uPass1Tex: gl.getUniformLocation(prog2, 'uPass1Tex'),
      uSrcSize: gl.getUniformLocation(prog2, 'uSrcSize'),
      uLogicalSize: gl.getUniformLocation(prog2, 'uLogicalSize'),
      uPass1Size: gl.getUniformLocation(prog2, 'uPass1Size'),
      uOutputSize: gl.getUniformLocation(prog2, 'uOutputSize'),
      uEdgeSharpness: gl.getUniformLocation(prog2, 'uEdgeSharpness'),
      uColorBoost: gl.getUniformLocation(prog2, 'uColorBoost'),
      uBloomIntensity: gl.getUniformLocation(prog2, 'uBloomIntensity'),
      uScanlines: gl.getUniformLocation(prog2, 'uScanlines'),
      uCrtMask: gl.getUniformLocation(prog2, 'uCrtMask'),
      uPaletteMode: gl.getUniformLocation(prog2, 'uPaletteMode'),
    };

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.allocatePass1Fbo(gl, this.srcWidth, this.srcHeight, 3);
    return true;
  }

  private allocatePass1Fbo(
    gl: WebGL2RenderingContext,
    w: number,
    h: number,
    scale: number
  ): void {
    const targetW = Math.min(1440, Math.max(w, w * scale));
    const targetH = Math.min(1080, Math.max(h, h * scale));
    if (this.pass1Width === targetW && this.pass1Height === targetH) return;

    this.pass1Width = targetW;
    this.pass1Height = targetH;

    gl.bindTexture(gl.TEXTURE_2D, this.pass1Tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      targetW,
      targetH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pass1Fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.pass1Tex,
      0
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  syncViewportSize(): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const rawW = rect.width > 0 ? rect.width : this.canvas.clientWidth;
    const rawH = rect.height > 0 ? rect.height : this.canvas.clientHeight;
    const cssW = rawW > 0 ? rawW : this.srcWidth;
    const cssH = rawH > 0 ? rawH : this.srcHeight;
    const nextW = Math.max(this.srcWidth, Math.min(2560, Math.round(cssW * dpr)));
    const nextH = Math.max(this.srcHeight, Math.min(1600, Math.round(cssH * dpr)));

    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
      this.outputWidth = nextW;
      this.outputHeight = nextH;
      return true;
    }
    this.outputWidth = nextW;
    this.outputHeight = nextH;
    return false;
  }

  setLegacyMode(mode: LegacyVideoMode): void {
    this.legacyMode = mode;
    this.redraw();
  }

  setGraphicsModel(config: GraphicsModelConfig): void {
    this.modelConfig = { ...config };
    this.redraw();
  }

  renderRgbaBytes(rgbaBytes: Uint8Array, width = this.srcWidth, height = this.srcHeight): void {
    this.lastRgbaBytes = rgbaBytes;
    this.lastSourceCanvas = null;
    if (this.contextLost || !this.gl || !this.srcTex) return;
    const gl = this.gl;

    this.logicalWidth = Math.max(1, width);
    this.logicalHeight = Math.max(1, height);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);

    if (width !== this.srcWidth || height !== this.srcHeight) {
      this.srcWidth = width;
      this.srcHeight = height;
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgbaBytes
      );
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBytes);
    }

    this.drawTwoPass();
  }

  renderFromCanvas(
    sourceCanvas: HTMLCanvasElement,
    logicalWidth?: number,
    logicalHeight?: number
  ): void {
    if (sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return;
    this.lastSourceCanvas = sourceCanvas;
    this.lastRgbaBytes = null;
    if (this.contextLost || !this.gl || !this.srcTex) return;
    const gl = this.gl;

    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    this.srcWidth = w;
    this.srcHeight = h;
    this.logicalWidth = Math.max(1, logicalWidth || w);
    this.logicalHeight = Math.max(1, logicalHeight || h);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

    this.drawTwoPass();
  }

  private drawTwoPass(): void {
    const gl = this.gl;
    if (!gl || !this.prog1 || !this.prog2 || !this.vao || !this.pass1Fbo || !this.srcTex || !this.pass1Tex) {
      return;
    }

    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (cw > 0 && ch > 0) {
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
      const expectedW = Math.max(this.logicalWidth, Math.min(2560, Math.round(cw * dpr)));
      const expectedH = Math.max(this.logicalHeight, Math.min(1600, Math.round(ch * dpr)));
      if (Math.abs(this.outputWidth - expectedW) > 2 || Math.abs(this.outputHeight - expectedH) > 2) {
        this.syncViewportSize();
      }
    }

    const { config, paletteMode } = resolveEffectiveModel(this.modelConfig, this.legacyMode);
    const pass1Scale =
      config.upscaleAlgo === 'vector_edge'
        ? 4
        : config.upscaleAlgo === 'xbr_edge' ||
            config.upscaleAlgo === 'scale_fx_hd' ||
            config.edgeSharpness > 0.01
          ? 3
          : 1;
    this.allocatePass1Fbo(gl, this.logicalWidth, this.logicalHeight, pass1Scale);

    gl.bindVertexArray(this.vao);

    // --- PASS 1: Render reconstruction & de-dithering into FBO ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pass1Fbo);
    gl.viewport(0, 0, this.pass1Width, this.pass1Height);
    gl.useProgram(this.prog1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(this.p1Locs.uSrcTex, 0);
    gl.uniform1f(this.p1Locs.uFlipSampleY, 1.0);
    gl.uniform2f(this.p1Locs.uSrcSize, this.srcWidth, this.srcHeight);
    gl.uniform2f(this.p1Locs.uLogicalSize, this.logicalWidth, this.logicalHeight);
    gl.uniform2f(this.p1Locs.uPassSize, this.pass1Width, this.pass1Height);
    gl.uniform1i(this.p1Locs.uUpscaleAlgo, algoToInt(config.upscaleAlgo));
    gl.uniform1i(this.p1Locs.uDeDither, config.deDither ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // --- PASS 2: Render CAS + Bloom + Color Boost + Scanlines/CRT/LCD to Screen ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.outputWidth, this.outputHeight);
    gl.useProgram(this.prog2);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pass1Tex);
    gl.uniform1i(this.p2Locs.uPass1Tex, 0);
    gl.uniform1f(this.p2Locs.uFlipSampleY, 0.0);
    gl.uniform2f(this.p2Locs.uSrcSize, this.srcWidth, this.srcHeight);
    gl.uniform2f(this.p2Locs.uLogicalSize, this.logicalWidth, this.logicalHeight);
    gl.uniform2f(this.p2Locs.uPass1Size, this.pass1Width, this.pass1Height);
    gl.uniform2f(this.p2Locs.uOutputSize, this.outputWidth, this.outputHeight);
    gl.uniform1f(this.p2Locs.uEdgeSharpness, config.edgeSharpness);
    gl.uniform1f(this.p2Locs.uColorBoost, config.colorBoost);
    gl.uniform1f(this.p2Locs.uBloomIntensity, config.bloomIntensity);
    gl.uniform1f(this.p2Locs.uScanlines, config.scanlines);
    gl.uniform1i(this.p2Locs.uCrtMask, maskToInt(config.crtMask));
    gl.uniform1i(this.p2Locs.uPaletteMode, paletteMode);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  redraw(): void {
    this.syncViewportSize();
    if (this.lastRgbaBytes) {
      this.renderRgbaBytes(this.lastRgbaBytes, this.srcWidth, this.srcHeight);
    } else if (this.lastSourceCanvas) {
      this.renderFromCanvas(this.lastSourceCanvas, this.logicalWidth, this.logicalHeight);
    }
  }

  destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    const gl = this.gl;
    if (gl) {
      if (this.srcTex) gl.deleteTexture(this.srcTex);
      if (this.pass1Tex) gl.deleteTexture(this.pass1Tex);
      if (this.pass1Fbo) gl.deleteFramebuffer(this.pass1Fbo);
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.prog1) gl.deleteProgram(this.prog1);
      if (this.prog2) gl.deleteProgram(this.prog2);
    }
    this.srcTex = null;
    this.pass1Tex = null;
    this.pass1Fbo = null;
    this.vbo = null;
    this.vao = null;
    this.prog1 = null;
    this.prog2 = null;
    this.gl = null;
  }
}
