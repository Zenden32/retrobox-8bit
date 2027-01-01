import { GraphicsEnhancementCore, type LegacyVideoMode } from './graphicsCore';
import type { GraphicsModelConfig } from './graphicsModel';

export type WebglVideoMode = LegacyVideoMode;

export class WebglVideoRenderer {
  private readonly core: GraphicsEnhancementCore;

  constructor(canvas: HTMLCanvasElement, texWidth = 256, texHeight = 240) {
    this.core = new GraphicsEnhancementCore(canvas, texWidth, texHeight);
  }

  init(): boolean {
    return this.core.init();
  }

  syncViewportSize(): boolean {
    return this.core.syncViewportSize();
  }

  setMode(mode: WebglVideoMode): void {
    this.core.setLegacyMode(mode);
  }

  setGraphicsModel(config: GraphicsModelConfig): void {
    this.core.setGraphicsModel(config);
  }

  renderFrame(rgbaBytes: Uint8Array): void {
    this.core.renderRgbaBytes(rgbaBytes);
  }

  redraw(): void {
    this.core.redraw();
  }

  destroy(): void {
    this.core.destroy();
  }
}
