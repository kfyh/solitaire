import { CanvasSource, Texture } from 'pixi.js';

export interface SkinManifest {
  name: string;
  cardWidth: number;
  cardHeight: number;
  textures: Record<string, string>;
}

export class SkinManager {
  public manifest!: SkinManifest;
  private sources = new Map<string, HTMLImageElement>();
  private textures = new Map<string, Texture>();
  private lastPixelW = 0;
  private lastPixelH = 0;
  private lastResolution = 0;

  public get cardAspectRatio(): number {
    return this.manifest.cardWidth / this.manifest.cardHeight;
  }

  public async load(skinName = 'classic'): Promise<void> {
    const basePath = `./assets/cards/${skinName}/`;
    const cacheBust = `?v=6`;
    const res = await fetch(`${basePath}skin.json${cacheBust}`);
    if (!res.ok) {
      throw new Error(`Failed to load skin manifest for "${skinName}": ${res.status}`);
    }
    this.manifest = (await res.json()) as SkinManifest;

    const entries = Object.entries(this.manifest.textures);
    const loaded = await Promise.all(
      entries.map(async ([key, filename]) => {
        const img = await this.loadImage(`${basePath}${filename}${cacheBust}`);
        return [key, img] as const;
      })
    );

    this.sources.clear();
    for (const [key, img] of loaded) {
      this.sources.set(key, img);
    }
  }

  private loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).finally(() => resolve(img));
        } else {
          resolve(img);
        }
      };
      img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
      img.src = src;
    });
  }

  /**
   * Rasterizes all cached source images at the exact physical pixel dimensions
   * for the current card size and device pixel ratio.
   * Returns true if textures were regenerated.
   */
  public rasterizeForCardSize(cardW: number, cardH: number, resolution: number): boolean {
    const pixelW = Math.max(1, Math.round(cardW * resolution));
    const pixelH = Math.max(1, Math.round(cardH * resolution));

    if (
      this.textures.size > 0 &&
      Math.abs(pixelW - this.lastPixelW) <= 1 &&
      Math.abs(pixelH - this.lastPixelH) <= 1 &&
      this.lastResolution === resolution
    ) {
      return false;
    }

    this.lastPixelW = pixelW;
    this.lastPixelH = pixelH;
    this.lastResolution = resolution;

    for (const [key, img] of this.sources) {
      const canvas = document.createElement('canvas');
      canvas.width = pixelW;
      canvas.height = pixelH;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, pixelW, pixelH);
      }

      const oldTex = this.textures.get(key);
      const tex = new Texture({
        source: new CanvasSource({
          resource: canvas,
        }),
      });
      this.textures.set(key, tex);
      if (oldTex) {
        oldTex.destroy(true);
      }
    }

    return true;
  }

  public getTexture(key: string): Texture {
    const tex = this.textures.get(key);
    if (!tex) {
      throw new Error(`Missing texture key in skin "${this.manifest?.name}": ${key}`);
    }
    return tex;
  }
}
