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

WORD = r'(?<![\w.])[A-Za-z_]\w*'
TYPE = r'float|u?int|bool|Mat|[bi]?vec\d|mat\d'

def shorten_locals(texts):
    """Inside every function give its own variables of two letters and more the first letters free there."""
    macros = {w for t in texts for l in t.split('\n') if l[:1] == '#' for w in re.findall(WORD, l)}
    parts = []                      # alternating: text outside functions, function from its parameters on
    for t in texts:
        spans, depth, p = [], 0, 0
        for m in re.finditer(r'[{}]', t):
            if m[0] == '{':
                if not depth:
                    a = max(t.rfind(c, 0, m.start()) for c in ';}\n') + 1
                    a = t.index('(', a) if re.match(r'\w+ \w+\(.*\)$', t[a:m.start()]) else -1
                depth += 1
            else:
                depth -= 1
                if not depth and a >= 0: spans += [t[p:a], t[a:m.end()]]; p = m.end()
        parts.append(spans + [t[p:]])
    shared = macros | {w for ps in parts for t in ps[::2] for w in re.findall(WORD, t)}
    def local(f):
        count = collections.Counter(re.findall(WORD, f))
        ours = set(re.findall(rf'\b(?:{TYPE}) (\w+)', f))
        for d in re.findall(rf'\b(?:{TYPE}) ([^;{{]*)', f):
            depth, name = 0, True
            for tok in re.findall(r'\w+|.', d):
                if name and re.match(r'[A-Za-z_]', tok) and not re.fullmatch(TYPE, tok): ours.add(tok)
                depth += (tok in '([') - (tok in ')]')
                if depth < 0: break
                name = tok == ',' and not depth
        free = (c for c in string.ascii_letters if c not in count and c not in macros)
        new = {n: next(free, n) for n, _ in count.most_common() if n in ours - shared - {'out', 'inout', 'in', 'const'} and len(n) > 1}
        return re.sub(WORD, lambda m: new.get(m[0], m[0]), f)
    return [''.join(local(t) if i & 1 else t for i, t in enumerate(ps)) for ps in parts]

assert shorten_locals(['float go(float abc){float xyz=abc.x,b=1.;}\n']) == ['float go(float a){float c=a.x,b=1.;}\n']

root = pathlib.Path(__file__).parent / 'src'
FILES = [('common', 'common.glsl'), ('scene', 'scene.frag'), ('taa', 'taa.frag'), ('post', 'post.frag'), ('text', 'text.frag'), ('bake', 'bake.frag')]
texts = shorten(shorten_locals([minify((root / f).read_text()) for _, f in FILES]))
for (_, f), t in zip(FILES, texts):
    print(f'{f}: {len(t)} bytes')
blob = b''.join(t.encode() + b'\0' for t in texts) + (root / 'cloth.bin').read_bytes()   # the simulated surplices, see tools/choir_cloth.py

def squash(x):
    t = (1, 2, 3, 6, 10, 16, 27, 45, 73, 120, 194, 310, 488, 747, 1101, 1546, 2047, 2549, 2994, 3348, 3607, 3785, 3901, 3975, 4022, 4050, 4068, 4079, 4085, 4089, 4092, 4093, 4094)
    if x > 2047: return 4095
    if x < -2047: return 0
    k = x & 127; x = (x >> 7) + 16
    return (t[x] * (128 - k) + t[x + 1] * k + 64) >> 7

def compress(data):
    """The encoder for src/unpack.h, step by step the same model."""
    M, M64 = 0xFFFFFFFF, (1 << 64) - 1
    stretch = []
    for x in range(-2047, 2048):
        while len(stretch) < 4096 and (len(stretch) <= squash(x) or x > 2046): stretch.append(x)
    model = [{} for _ in range(9)]
    weight = [[10667] * 9 for _ in range(257 << 8)]
    lo, hi, out = 0, M, bytearray()
    raw = kind = runs = word = depth = 0
    for byte in data:
        h = [raw & 0xFF, raw & 0xFFFF, raw & 0xFFFFFF, raw << 24 & M64, kind & M, kind, runs << 24 & M64, (runs & 0xFFFF) << 8 | depth, word]
        h = [v * 0x9E3779B97F4A7C15 & M64 for v in h]
        h = [v ^ v >> 32 for v in h]
        c = 1
        while c < 256:
            w, w2 = weight[(runs & 0xFF00) + c], weight[65536 + (raw & 255)]
            keys = [((v + c) * 0xD6E8FEB86659FD93 & M64) >> 44 for v in h]
            slots = [m.get(k, 1 << 31) for m, k in zip(model, keys)]
            x = [stretch[s >> 20] for s in slots]
            p = squash(sum(a * (b + d) for a, b, d in zip(x, w, w2)) >> 16)
            mid = lo + ((hi - lo) * (p * 16 + 8) >> 16)
            bit = byte >> 7 & 1; byte = byte << 1 & 255
            if bit: hi = mid
            else: lo = mid + 1
            while not (lo ^ hi) >> 24:
                out.append(hi >> 24); lo = lo << 8 & M; hi = hi << 8 & M | 255
            err = ((bit << 12) - p) * 6
            for i in range(9):
                seen, q = slots[i] & 1023, slots[i] >> 10
                q = q + (0x3FFFFF - q) * 2 // (2 * seen + 3) if bit else q - q * 2 // (2 * seen + 3)
                d = (x[i] * err + 8192) >> 14
                w[i] += d; w2[i] += d
                model[i][keys[i]] = q << 10 | (seen + 1 if seen < 8 else seen)
            c = c * 2 + bit
        c &= 255
        k = 1 if 48 <= c <= 57 else 2 if 97 <= c | 32 <= 122 else c
        word = (word + c) * 0x2F0B4C47 & M64 if k < 3 else 0
        raw = (raw << 8 | c) & M64; kind = (kind << 8 | k) & M64
        if k > 2 or k != runs & 255: runs = (runs << 8 | k) & M64
        depth += (c == 40) - (c == 41)
    return bytes(out) + lo.to_bytes(4, 'big')

tag = f'// {zlib.crc32(blob + pathlib.Path(__file__).read_bytes()):08x}\n'   # packing takes seconds: only when needed
target = root / 'shaders.h'
if not target.exists() or not target.read_text().startswith(tag):
    data = compress(blob)
    names = [n for n, _ in FILES] + ['cloth']
    target.write_text(tag + f'enum{{{",".join("SH_" + n.upper() for n in names)}}};\nstatic const char *shd[{len(names)}];\n'
                      f'static char sh_blob[{len(blob)}];\n'
                      f'static const unsigned char sh_packed[]={{{",".join(map(str, data))}}};\n')
    print(f'packed: {len(blob)} -> {len(data)} bytes')
