import { NES } from 'jsnes';

export const JSNES_SUPPORTED_MAPPERS = new Set<number>([
  0, 1, 2, 3, 4, 5, 7, 9, 11, 30, 34, 38, 66, 71, 79, 94, 118, 119, 140, 180, 240, 241,
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapperCtor = new (nes: NES) => any;

let cachedMapper0Ctor: MapperCtor | null = null;
let cachedMapper30Ctor: MapperCtor | null = null;

function buildDummyNromBinary(): string {
  const bytes = new Uint8Array(16 + 16384);
  bytes[0] = 0x4e; // 'N'
  bytes[1] = 0x45; // 'E'
  bytes[2] = 0x53; // 'S'
  bytes[3] = 0x1a;
  bytes[4] = 1; // 1 x 16KB PRG
  bytes[5] = 0; // CHR-RAM
  bytes[6] = 0; // Mapper 0
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function getMapper0Constructor(): MapperCtor {
  if (cachedMapper0Ctor) return cachedMapper0Ctor;
  const dummyNes = new NES({
    onFrame: () => {},
    onAudioSample: () => {},
    emulateSound: false,
  });
  dummyNes.loadROM(buildDummyNromBinary());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mmap = (dummyNes as any).mmap;
  cachedMapper0Ctor = mmap.constructor as MapperCtor;
  return cachedMapper0Ctor;
}

/**
 * Creates Mapper 30 (UNROM 512) extending jsnes's internal Mapper0 class.
 * Spec: https://www.nesdev.org/wiki/UNROM_512
 * - Bits 0-4: 16KB PRG-ROM bank at $8000-$BFFF ($C000-$FFFF fixed to last bank)
 * - Bits 5-6: 8KB CHR-RAM bank (4 banks = 32KB total)
 * - Bit 7: 1-screen nametable select when header specifies 1-screen mode
 */
function getMapper30Constructor(): MapperCtor {
  if (cachedMapper30Ctor) return cachedMapper30Ctor;
  const Mapper0Base = getMapper0Constructor();

  class Mapper30 extends Mapper0Base {
    static mapperName = 'UNROM 512';
    private prgBank = 0;
    private chrBank = 0;
    private mirroringBit = 0;
    private singleScreen = false;
    private chrRam = new Uint8Array(4 * 8192);

    constructor(nes: NES) {
      super(nes);
    }

    private syncChrFromPpu(bank: number): void {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ppu = (this.nes as any).ppu;
      if (!ppu?.vramMem) return;
      const offset = (bank & 0x03) * 8192;
      for (let i = 0; i < 8192; i++) {
        this.chrRam[offset + i] = ppu.vramMem[i];
      }
    }

    private loadChrBankToPpu(bank: number): void {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ppu = (this.nes as any).ppu;
      if (!ppu?.vramMem || !ppu?.ptTile) return;
      if (typeof ppu.triggerRendering === 'function') {
        ppu.triggerRendering();
      }
      const offset = (bank & 0x03) * 8192;
      for (let i = 0; i < 8192; i++) {
        ppu.vramMem[i] = this.chrRam[offset + i];
      }
      for (let tile = 0; tile < 512; tile++) {
        const base = tile << 4;
        const pt = ppu.ptTile[tile];
        if (!pt) continue;
        for (let y = 0; y < 8; y++) {
          pt.setScanline(y, ppu.vramMem[base + y], ppu.vramMem[base + y + 8]);
        }
      }
    }

    private applyMirroring(): void {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nesAny = this.nes as any;
      if (!nesAny.ppu || !nesAny.rom) return;
      if (this.singleScreen) {
        nesAny.ppu.setMirroring(
          this.mirroringBit
            ? nesAny.rom.SINGLESCREEN_MIRRORING2
            : nesAny.rom.SINGLESCREEN_MIRRORING
        );
      }
    }

    write(address: number, value: number): void {
      if (address < 0x8000) {
        super.write(address, value);
        return;
      }

      // Flashable UNROM-512 boards decode $8000-$BFFF for flash and $C000-$FFFF for banking,
      // while non-flashable boards decode the entire $8000-$FFFF range for banking.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rom = (this.nes as any).rom;
      if (rom?.batteryRam && address < 0xc000) {
        return;
      }

      const nextPrg = value & 0x1f;
      if (nextPrg !== this.prgBank) {
        this.prgBank = nextPrg;
        this.loadRomBank(this.prgBank, 0x8000);
      }

      const nextChr = (value >> 5) & 0x03;
      if (nextChr !== this.chrBank) {
        this.syncChrFromPpu(this.chrBank);
        this.chrBank = nextChr;
        this.loadChrBankToPpu(this.chrBank);
      }

      if (this.singleScreen) {
        const nextMir = (value >> 7) & 0x01;
        if (nextMir !== this.mirroringBit) {
          this.mirroringBit = nextMir;
          this.applyMirroring();
        }
      }
    }

    loadROM(): void {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rom = (this.nes as any).rom;
      if (!rom?.valid || rom.romCount < 1) {
        throw new Error('UNROM 512: некорректный образ ROM.');
      }

      this.prgBank = 0;
      this.chrBank = 0;
      this.mirroringBit = 0;
      this.chrRam.fill(0);

      // On UNROM 512, header fourScreen=1 with mirroring=0 indicates 1-screen switchable mirroring
      this.singleScreen = Boolean(rom.fourScreen && rom.mirroring === 0);

      this.loadRomBank(0, 0x8000);
      this.loadRomBank(rom.romCount - 1, 0xc000);
      this.loadCHRROM();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cpu = (this.nes as any).cpu;
      cpu.requestIrq(cpu.IRQ_RESET);
    }

    canWriteChr(): boolean {
      // UNROM 512 always uses 32KB CHR-RAM
      return true;
    }

    toJSON(): Record<string, unknown> {
      this.syncChrFromPpu(this.chrBank);
      return {
        ...super.toJSON(),
        prgBank: this.prgBank,
        chrBank: this.chrBank,
        mirroringBit: this.mirroringBit,
        singleScreen: this.singleScreen,
        chrRam: Array.from(this.chrRam),
      };
    }

    fromJSON(state: Record<string, unknown>): void {
      super.fromJSON(state);
      this.prgBank = Number(state.prgBank ?? 0);
      this.chrBank = Number(state.chrBank ?? 0);
      this.mirroringBit = Number(state.mirroringBit ?? 0);
      this.singleScreen = Boolean(state.singleScreen);
      if (Array.isArray(state.chrRam) && state.chrRam.length === 4 * 8192) {
        this.chrRam.set(state.chrRam as number[]);
      }
      this.loadRomBank(this.prgBank, 0x8000);
      this.loadChrBankToPpu(this.chrBank);
      this.applyMirroring();
    }
  }

  cachedMapper30Ctor = Mapper30;
  return Mapper30;
}

export function getCustomMapper(mapperType: number): MapperCtor | null {
  if (mapperType === 30) {
    return getMapper30Constructor();
  }
  return null;
}

export function installCustomMappers(nes: NES): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nesAny = nes as any;
  if (nesAny.__customMappersInstalled) return;
  nesAny.__customMappersInstalled = true;

  const originalReset = nes.reset.bind(nes);

  nes.reset = () => {
    const rom = nesAny.rom;
    if (rom && typeof rom.mapperType === 'number') {
      const CustomCtor = getCustomMapper(rom.mapperType);
      if (CustomCtor) {
        rom.mapperSupported = () => true;
        rom.createMapper = () => new CustomCtor(nes);
      }
    }
    originalReset();
    // Apply initial UNROM-512 single-screen mirroring after NES.reset() sets header mirroring
    if (rom && rom.mapperType === 30 && rom.fourScreen && rom.mirroring === 0) {
      nesAny.ppu?.setMirroring(rom.SINGLESCREEN_MIRRORING);
    }
  };
}
