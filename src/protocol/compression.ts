const DEFAULT_MAX_OUTPUT = 5 * 1024 * 1024;

export class Lz4BlockCompression {
  decompress(source: Uint8Array, maxOutput = DEFAULT_MAX_OUTPUT): Uint8Array {
    const output: number[] = [];
    let position = 0;

    while (position < source.length) {
      const token = source[position++];
      if (token === undefined) break;

      let literalLength = token >>> 4;
      if (literalLength === 15) {
        while (position < source.length) {
          const byte = source[position++];
          if (byte === undefined) break;
          literalLength += byte;
          if (byte !== 255) break;
        }
      }

      if (position + literalLength > source.length) {
        throw new RangeError("LZ4: literal length out of bounds");
      }
      for (let index = 0; index < literalLength; index += 1) {
        output.push(source[position + index] as number);
      }
      position += literalLength;
      this.ensureSize(output.length, maxOutput);
      if (position >= source.length) break;

      if (position + 1 >= source.length) throw new RangeError("LZ4: incomplete offset");
      const offset = (source[position] as number) | ((source[position + 1] as number) << 8);
      position += 2;
      if (offset === 0) throw new RangeError("LZ4: zero offset");

      let matchLength = (token & 0x0f) + 4;
      if ((token & 0x0f) === 0x0f) {
        while (position < source.length) {
          const byte = source[position++];
          if (byte === undefined) break;
          matchLength += byte;
          if (byte !== 255) break;
        }
      }

      const matchPosition = output.length - offset;
      if (matchPosition < 0) throw new RangeError("LZ4: match out of bounds");
      for (let index = 0; index < matchLength; index += 1) {
        output.push(output[matchPosition + (index % offset)] as number);
      }
      this.ensureSize(output.length, maxOutput);
    }

    return Uint8Array.from(output);
  }

  private ensureSize(size: number, maximum: number): void {
    if (size > maximum) throw new RangeError("LZ4: output too large");
  }
}

export class ZstdCompression {
  decompress(source: Uint8Array, maxOutput = DEFAULT_MAX_OUTPUT): Uint8Array {
    const output = Bun.zstdDecompressSync(source);
    if (output.byteLength > maxOutput) throw new RangeError("Zstd: output too large");
    return output;
  }
}
