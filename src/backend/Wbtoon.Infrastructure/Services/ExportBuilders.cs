using System.Buffers.Binary;
using System.Globalization;
using System.IO.Compression;
using System.Text;

namespace Wbtoon.Infrastructure.Services;

public sealed record RawImageFrame(int Width, int Height, byte[] Rgb24);

/// <summary>
/// Pure .NET binary exporters for CBZ (Zip + ComicInfo.xml), PDF 1.4, and 2-layer Adobe PSD (8BPS).
/// </summary>
public static class ExportBuilders
{
    public static byte[] BuildCbzBytes(
        string seriesTitle,
        decimal chapterNumber,
        string targetLang,
        IReadOnlyList<(int PageIndex, byte[] ImageBytes, string Extension)> pages)
    {
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var p in pages.OrderBy(x => x.PageIndex))
            {
                var ext = string.IsNullOrWhiteSpace(p.Extension) ? ".png" : p.Extension;
                var entry = zip.CreateEntry($"{p.PageIndex + 1:000}{ext}", CompressionLevel.Optimal);
                using var es = entry.Open();
                es.Write(p.ImageBytes, 0, p.ImageBytes.Length);
            }

            var xml = $"""
                <?xml version="1.0" encoding="utf-8"?>
                <ComicInfo>
                  <Series>{System.Security.SecurityElement.Escape(seriesTitle)}</Series>
                  <Number>{chapterNumber.ToString(CultureInfo.InvariantCulture)}</Number>
                  <LanguageISO>{System.Security.SecurityElement.Escape(targetLang)}</LanguageISO>
                  <PageCount>{pages.Count}</PageCount>
                </ComicInfo>
                """;
            var xmlEntry = zip.CreateEntry("ComicInfo.xml", CompressionLevel.Optimal);
            using var xs = xmlEntry.Open();
            var xmlBytes = Encoding.UTF8.GetBytes(xml);
            xs.Write(xmlBytes, 0, xmlBytes.Length);
        }
        return ms.ToArray();
    }

    public static byte[] BuildPdfBytes(IReadOnlyList<RawImageFrame> frames)
    {
        if (frames.Count == 0)
            throw new ArgumentException("At least one page frame is required for PDF export.", nameof(frames));

        using var ms = new MemoryStream();
        var offsets = new List<long>();
        void WriteAscii(string text)
        {
            var bytes = Encoding.ASCII.GetBytes(text);
            ms.Write(bytes, 0, bytes.Length);
        }

        WriteAscii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

        // Object layout: 1 = Catalog, 2 = Pages, then for each page i: [3+3*i]=Page, [4+3*i]=Image, [5+3*i]=Content
        offsets.Add(ms.Position);
        WriteAscii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        offsets.Add(ms.Position);
        var kids = string.Join(" ", frames.Select((_, i) => $"{3 + i * 3} 0 R"));
        WriteAscii($"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {frames.Count} >>\nendobj\n");

        for (var i = 0; i < frames.Count; i++)
        {
            var f = frames[i];
            var pageObj = 3 + i * 3;
            var imgObj = pageObj + 1;
            var contentObj = pageObj + 2;
            var compressed = ZlibCompress(f.Rgb24);

            offsets.Add(ms.Position);
            WriteAscii(
                $"{pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {f.Width} {f.Height}] " +
                $"/Resources << /XObject << /Im0 {imgObj} 0 R >> >> /Contents {contentObj} 0 R >>\nendobj\n");

            offsets.Add(ms.Position);
            WriteAscii(
                $"{imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width {f.Width} /Height {f.Height} " +
                $"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {compressed.Length} >>\nstream\n");
            ms.Write(compressed, 0, compressed.Length);
            WriteAscii("\nendstream\nendobj\n");

            var drawCmd = $"q\n{f.Width} 0 0 {f.Height} 0 0 cm\n/Im0 Do\nQ\n";
            var drawBytes = Encoding.ASCII.GetBytes(drawCmd);
            offsets.Add(ms.Position);
            WriteAscii($"{contentObj} 0 obj\n<< /Length {drawBytes.Length} >>\nstream\n");
            ms.Write(drawBytes, 0, drawBytes.Length);
            WriteAscii("endstream\nendobj\n");
        }

        var xrefStart = ms.Position;
        WriteAscii($"xref\n0 {offsets.Count + 1}\n0000000000 65535 f \n");
        foreach (var off in offsets)
        {
            WriteAscii($"{off:0000000000} 00000 n \n");
        }
        WriteAscii($"trailer\n<< /Size {offsets.Count + 1} /Root 1 0 R >>\nstartxref\n{xrefStart}\n%%EOF\n");
        return ms.ToArray();
    }

    /// <summary>
    /// Builds an Adobe Photoshop v1 RGB 8-bit PSD (8BPS) with 2 editable raster layers ("Original Raw", "Translated TR").
    /// </summary>
    public static byte[] BuildLayeredPsdBytes(RawImageFrame rawLayer, RawImageFrame translatedLayer)
    {
        var w = Math.Max(1, translatedLayer.Width);
        var h = Math.Max(1, translatedLayer.Height);
        var rawFitted = EnsureSizeRgb(rawLayer, w, h);
        var trFitted = EnsureSizeRgb(translatedLayer, w, h);

        using var ms = new MemoryStream();
        void WriteU16(ushort v) { Span<byte> b = stackalloc byte[2]; BinaryPrimitives.WriteUInt16BigEndian(b, v); ms.Write(b); }
        void WriteU32(uint v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteUInt32BigEndian(b, v); ms.Write(b); }

        // 1. File Header Section (26 bytes)
        ms.Write("8BPS"u8);
        WriteU16(1); // Version 1 PSD
        ms.Write(new byte[6]); // Reserved
        WriteU16(3); // Channels (RGB)
        WriteU32((uint)h);
        WriteU32((uint)w);
        WriteU16(8); // Bits per channel
        WriteU16(3); // Color mode = RGB

        // 2. Color Mode Data + Image Resources (empty)
        WriteU32(0);
        WriteU32(0);

        // 3. Layer and Mask Information Section
        using var layerSection = new MemoryStream();
        using var layerInfo = new MemoryStream();
        var planeSize = w * h;
        var layers = new (string Name, byte[] Rgb)[] { ("Original Raw", rawFitted), ("Translated TR", trFitted) };

        void WriteInfoU16(ushort v) { Span<byte> b = stackalloc byte[2]; BinaryPrimitives.WriteUInt16BigEndian(b, v); layerInfo.Write(b); }
        void WriteInfoI16(short v) { Span<byte> b = stackalloc byte[2]; BinaryPrimitives.WriteInt16BigEndian(b, v); layerInfo.Write(b); }
        void WriteInfoU32(uint v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteUInt32BigEndian(b, v); layerInfo.Write(b); }
        void WriteInfoI32(int v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteInt32BigEndian(b, v); layerInfo.Write(b); }

        WriteInfoI16((short)layers.Length);
        foreach (var (name, _) in layers)
        {
            WriteInfoI32(0); WriteInfoI32(0); WriteInfoI32(h); WriteInfoI32(w); // Top, Left, Bottom, Right
            WriteInfoU16(3); // Channels
            for (short ch = 0; ch < 3; ch++)
            {
                WriteInfoI16(ch);
                WriteInfoU32((uint)(2 + planeSize)); // Raw compression flag (2) + plane bytes
            }
            layerInfo.Write("8BIMnorm"u8);
            layerInfo.WriteByte(255); // Opacity
            layerInfo.WriteByte(0);   // Clipping
            layerInfo.WriteByte(0);   // Flags (visible)
            layerInfo.WriteByte(0);   // Filler
            var nameBytes = Encoding.ASCII.GetBytes(name);
            var paddedLen = ((1 + nameBytes.Length + 3) / 4) * 4;
            WriteInfoU32((uint)(8 + paddedLen)); // Extra data length (masks=0 + blending=0 + name)
            WriteInfoU32(0); // Layer mask data len
            WriteInfoU32(0); // Blending ranges len
            layerInfo.WriteByte((byte)nameBytes.Length);
            layerInfo.Write(nameBytes);
            for (var pad = 1 + nameBytes.Length; pad < paddedLen; pad++) layerInfo.WriteByte(0);
        }

        foreach (var (_, rgb) in layers)
        {
            for (var ch = 0; ch < 3; ch++)
            {
                WriteInfoU16(0); // Raw compression
                for (var idx = ch; idx < rgb.Length; idx += 3) layerInfo.WriteByte(rgb[idx]);
            }
        }
        if (layerInfo.Length % 2 != 0) layerInfo.WriteByte(0);

        var layerInfoBytes = layerInfo.ToArray();
        Span<byte> lenBuf = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32BigEndian(lenBuf, (uint)layerInfoBytes.Length);
        layerSection.Write(lenBuf);
        layerSection.Write(layerInfoBytes);
        BinaryPrimitives.WriteUInt32BigEndian(lenBuf, 0); // Global layer mask info
        layerSection.Write(lenBuf);

        var layerSectionBytes = layerSection.ToArray();
        WriteU32((uint)layerSectionBytes.Length);
        ms.Write(layerSectionBytes);

        // 4. Merged Composite Image Data (Raw RGB planar)
        WriteU16(0); // Raw
        for (var ch = 0; ch < 3; ch++)
        {
            for (var idx = ch; idx < trFitted.Length; idx += 3) ms.WriteByte(trFitted[idx]);
        }
        return ms.ToArray();
    }

    public static RawImageFrame DecodeImageToRgb24(byte[] bytes, int fallbackW, int fallbackH)
    {
        if (bytes.Length >= 33 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
        {
            if (TryDecodePngRgb24(bytes, out var frame))
                return frame;
        }
        var w = Math.Max(1, fallbackW);
        var h = Math.Max(1, fallbackH);
        var fill = new byte[w * h * 3];
        Array.Fill(fill, (byte)245);
        return new RawImageFrame(w, h, fill);
    }

    private static bool TryDecodePngRgb24(byte[] png, out RawImageFrame frame)
    {
        frame = new RawImageFrame(1, 1, new byte[3]);
        var pos = 8;
        int w = 0, h = 0;
        byte bitDepth = 0, colorType = 0;
        using var idat = new MemoryStream();

        while (pos + 8 <= png.Length)
        {
            var len = BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(pos, 4));
            var type = Encoding.ASCII.GetString(png, pos + 4, 4);
            pos += 8;
            if (len < 0 || pos + len + 4 > png.Length) return false;

            if (type == "IHDR" && len >= 13)
            {
                w = BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(pos, 4));
                h = BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(pos + 4, 4));
                bitDepth = png[pos + 8];
                colorType = png[pos + 9];
            }
            else if (type == "IDAT")
            {
                idat.Write(png, pos, len);
            }
            else if (type == "IEND")
            {
                break;
            }
            pos += len + 4;
        }

        if (w <= 0 || h <= 0 || bitDepth != 8 || (colorType != 2 && colorType != 6 && colorType != 0))
            return false;

        var bpp = colorType == 6 ? 4 : colorType == 2 ? 3 : 1;
        var stride = w * bpp;
        idat.Position = 0;
        using var z = new ZLibStream(idat, CompressionMode.Decompress);
        using var rawOut = new MemoryStream();
        z.CopyTo(rawOut);
        var raw = rawOut.ToArray();
        if (raw.Length < h * (1 + stride)) return false;

        var scanlines = new byte[h * stride];
        for (var y = 0; y < h; y++)
        {
            var srcOff = y * (1 + stride);
            var filter = raw[srcOff];
            var dstOff = y * stride;
            for (var x = 0; x < stride; x++)
            {
                var val = raw[srcOff + 1 + x];
                var a = x >= bpp ? scanlines[dstOff + x - bpp] : 0;
                var b = y > 0 ? scanlines[(y - 1) * stride + x] : 0;
                var c = (y > 0 && x >= bpp) ? scanlines[(y - 1) * stride + x - bpp] : 0;
                scanlines[dstOff + x] = filter switch
                {
                    1 => (byte)(val + a),
                    2 => (byte)(val + b),
                    3 => (byte)(val + ((a + b) / 2)),
                    4 => (byte)(val + Paeth(a, b, c)),
                    _ => val,
                };
            }
        }

        var rgb = new byte[w * h * 3];
        for (var i = 0; i < w * h; i++)
        {
            if (bpp == 1)
            {
                var g = scanlines[i];
                rgb[i * 3] = g; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = g;
            }
            else
            {
                rgb[i * 3] = scanlines[i * bpp];
                rgb[i * 3 + 1] = scanlines[i * bpp + 1];
                rgb[i * 3 + 2] = scanlines[i * bpp + 2];
            }
        }
        frame = new RawImageFrame(w, h, rgb);
        return true;
    }

    private static int Paeth(int a, int b, int c)
    {
        var p = a + b - c;
        var pa = Math.Abs(p - a);
        var pb = Math.Abs(p - b);
        var pc = Math.Abs(p - c);
        if (pa <= pb && pa <= pc) return a;
        return pb <= pc ? b : c;
    }

    private static byte[] EnsureSizeRgb(RawImageFrame frame, int w, int h)
    {
        if (frame.Width == w && frame.Height == h && frame.Rgb24.Length == w * h * 3)
            return frame.Rgb24;
        var outRgb = new byte[w * h * 3];
        var copyW = Math.Min(w, frame.Width);
        var copyH = Math.Min(h, frame.Height);
        for (var y = 0; y < copyH; y++)
            Array.Copy(frame.Rgb24, y * frame.Width * 3, outRgb, y * w * 3, copyW * 3);
        return outRgb;
    }

    private static byte[] ZlibCompress(byte[] data)
    {
        using var ms = new MemoryStream();
        using (var z = new ZLibStream(ms, CompressionLevel.Optimal, leaveOpen: true))
            z.Write(data, 0, data.Length);
        return ms.ToArray();
    }
}
