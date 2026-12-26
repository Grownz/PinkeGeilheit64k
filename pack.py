"""Minify the GLSL sources and embed them as C strings in src/shaders.h."""
import collections, pathlib, re, string, zlib

def minify(src):
    src = re.sub(r'//[^\n]*|/\*.*?\*/', '', src, flags=re.S)
    out, code = [], []
    def flush():
        s = re.sub(r'\s+', ' ', ' '.join(code))
        s = re.sub(r' ?([{}()\[\];,=+\-*/<>!&|?:]) ?', r'\1', s)
        if s: out.append(s)
        code.clear()
    for line in src.split('\n'):
        line = line.strip()
        if line.startswith('#'):
            flush(); out.append(line)
        else:
            code.append(line)
    flush()
    return '\n'.join(out) + '\n'

assert minify('#define A(x) (x)\nfloat a = 1. - .5; // c\n') == '#define A(x) (x)\nfloat a=1.-.5;\n'

def shorten(texts):
    """Give our own identifiers of three letters and more the free one and two letter names, most used first."""
    code = '\n'.join(l for t in texts for l in t.split('\n') if l[:1] != '#')
    macros = '\n'.join(l for t in texts for l in t.split('\n') if l[:1] == '#')
    word = r'(?<![\w.])[A-Za-z_]\w*'
    names = collections.Counter(re.findall(word, code))
    ours = set(re.findall(r'\b(?:float|u?int|bool|void|Mat|[bi]?vec\d|mat\d)[ ](\w+)', code)) | set(re.findall(r'[,;](\w+)=(?!=)', code))
    fixed = set(re.findall(r'\w+', macros)) | set(re.findall(r'\.(\w+)', code)) | {'main'}
    letters = string.ascii_letters
    free = (a + b for a in [''] + list(letters) for b in letters if a + b not in names and a + b not in fixed | {'do', 'if', 'in'})
    new = {n: next(free) for n, _ in names.most_common() if n in ours - fixed and len(n) > 2 and not n[0].isdigit()}
    return ['\n'.join(l if l[:1] == '#' else re.sub(word, lambda m: new.get(m[0], m[0]), l) for l in t.split('\n')) for t in texts]

assert shorten(['float abc=1.,xyz=x.abd+abc;']) == ['float a=1.,b=x.abd+a;']

root = pathlib.Path(__file__).parent / 'src'
FILES = [('common', 'common.glsl'), ('scene', 'scene.frag'), ('taa', 'taa.frag'), ('post', 'post.frag'), ('text', 'text.frag')]
texts = shorten([minify((root / f).read_text()) for _, f in FILES])
for (_, f), t in zip(FILES, texts):
    print(f'{f}: {len(t)} bytes')
blob = b''.join(t.encode() + b'\0' for t in texts)

def squash(x):
    t = (1, 2, 3, 6, 10, 16, 27, 45, 73, 120, 194, 310, 488, 747, 1101, 1546, 2047, 2549, 2994, 3348, 3607, 3785, 3901, 3975, 4022, 4050, 4068, 4079, 4085, 4089, 4092, 4093, 4094)
    if x > 2047: return 4095
    if x < -2047: return 0
    k = x & 127; x = (x >> 7) + 16
    return (t[x] * (128 - k) + t[x + 1] * k + 64) >> 7

def compress(data):
    """The encoder for src/unpack.h, step by step the same model."""
    M = 0xFFFFFFFF
    stretch = []
    for x in range(-2047, 2048):
        while len(stretch) < 4096 and (len(stretch) <= squash(x) or x > 2046): stretch.append(x)
    model = [{} for _ in range(8)]
    weight = [[1 << 14] * 8 for _ in range(256)]
    lo, hi, word, out = 0, M, 0, bytearray()
    for n, byte in enumerate(data):
        h, a = [], 0
        for i in range(8):
            v = ((word if i == 7 else a) * 0x9E3779B1 + i) & M
            h.append(v ^ v >> 15)
            if i < n: a = (a + data[n - 1 - i] + 1) * 0x2F0B4C47 & M
        c = 1
        while c < 256:
            w = weight[c]
            keys = [((v + c * 0x9E3779B1) * 0xD6E8FEB9 & M) >> 12 for v in h]
            slots = [m.get(k, 1 << 31) for m, k in zip(model, keys)]
            x = [stretch[s >> 20] for s in slots]
            p = squash(sum(map(int.__mul__, x, w)) >> 16)
            mid = lo + ((hi - lo) * (p * 16 + 8) >> 16)
            bit = byte >> 7 & 1; byte = byte << 1 & 255
            if bit: hi = mid
            else: lo = mid + 1
            while not (lo ^ hi) >> 24:
                out.append(hi >> 24); lo = lo << 8 & M; hi = hi << 8 & M | 255
            err = ((bit << 12) - p) * 14
            for i in range(8):
                seen, q = slots[i] & 1023, slots[i] >> 10
                q = q + (0x3FFFFF - q) * 2 // (2 * seen + 3) if bit else q - q * 2 // (2 * seen + 3)
                w[i] += (x[i] * err + 8192) >> 14
                model[i][keys[i]] = q << 10 | (seen + 1 if seen < 20 else seen)
            c = c * 2 + bit
        c &= 255
        word = (word + c) * 0x2F0B4C47 & M if chr(c).isalnum() else 0
    return bytes(out) + lo.to_bytes(4, 'big')

tag = f'// {zlib.crc32(blob + pathlib.Path(__file__).read_bytes()):08x}\n'   # packing takes seconds: only when needed
target = root / 'shaders.h'
if not target.exists() or not target.read_text().startswith(tag):
    data = compress(blob)
    names = [n for n, _ in FILES]
    target.write_text(tag + f'static const char *{",*".join("sh_" + n for n in names)};\n'
                      f'static const char **const sh_all[]={{{",".join("&sh_" + n for n in names)}}};\n'
                      f'static char sh_blob[{len(blob)}];\n'
                      f'static const unsigned char sh_packed[]={{{",".join(map(str, data))}}};\n')
    print(f'packed: {len(blob)} -> {len(data)} bytes')
