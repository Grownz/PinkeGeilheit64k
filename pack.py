"""Minify the GLSL sources and embed them as C strings in src/shaders.h."""
import ctypes as C, json, pathlib, re, sys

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

root = pathlib.Path(__file__).parent / 'src'
FILES = [('common', 'common.glsl'), ('scene', 'scene.frag'), ('taa', 'taa.frag'), ('post', 'post.frag'), ('text', 'text.frag')]
texts = [minify((root / f).read_text()) for _, f in FILES]
for (_, f), t in zip(FILES, texts):
    print(f'{f}: {len(t)} bytes')
blob = b''.join(t.encode() + b'\0' for t in texts)
names = ','.join('*sh_' + n for n, _ in FILES)
h = [f'static const char {names};\n', '#ifdef _WIN32\n']
# Windows: MSZIP via the OS compression API (cabinet.dll), about 2.5:1 on GLSL
if sys.platform == 'win32':
    cab = C.windll.cabinet
    comp, n = C.c_void_p(), C.c_size_t()
    out = C.create_string_buffer(len(blob) + 4096)
    assert cab.CreateCompressor(2, None, C.byref(comp))
    assert cab.Compress(comp, blob, C.c_size_t(len(blob)), out, C.c_size_t(len(out)), C.byref(n))
    data = out.raw[:n.value]
    h.append('static const unsigned char sh_packed[]={%s};\n' % ','.join(map(str, data)))
    h.append(f'static char sh_blob[{len(blob)}];\n')
    h.append('static void unpack(void){\n DECOMPRESSOR_HANDLE d; SIZE_T n;\n'
             ' if(!CreateDecompressor(COMPRESS_ALGORITHM_MSZIP,0,&d)||!Decompress(d,sh_packed,sizeof sh_packed,sh_blob,sizeof sh_blob,&n)) fatal("shader unpack failed");\n'
             ' const char *p=sh_blob;\n' + ''.join(f' sh_{n}=p; while(*p++);\n' for n, _ in FILES) + '}\n')
    print(f'packed: {len(blob)} -> {len(data)} bytes')
# elsewhere: plain strings
h.append('#else\nstatic void unpack(void){\n')
for (name, _), t in zip(FILES, texts):
    h.append(f' sh_{name}={json.dumps(t)};\n')
h.append('}\n#endif\n')
(root / 'shaders.h').write_text(''.join(h))
