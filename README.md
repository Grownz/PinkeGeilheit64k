# demo: a 64K intro

Ten scenes, 5:00 plus a 6 s credit, 128 BPM. Everything (geometry, materials, sky, music) is computed at run time.
`demo.exe` is **65,024 bytes**, built with plain MSVC and no packer.

| No. | Time | Scene | Shows |
|-----|------|-------|-------|
| 1 | 0:00 | Genesis | Animated Mandelbulb in a nebula, orbited by embers, a shock ring on each kick, ending on a slow zoom into it |
| 2 | 0:30 | Grove | Mushroom forest in three sizes, water, god rays, spores |
| 3 | 1:00 | Reef | Translucent moon jellyfish; clownfish, blue tang, Moorish idol, emperor angelfish, lionfish |
| 4 | 1:30 | Megacity | Stacked air lanes, yellow cabs and police cruisers, street traffic, light streaks, neon adverts in rusty steel frames; each car you hear is one passing the camera |
| 5 | 2:00 | Orbit | Turning station with its full name on the rear of the ring, engine plume, beacons and two shuttles, ringed gas giant and a lensing black hole |
| 6 | 2:30 | Night race | Street race through a wet neon city: two rivals, traffic, two drifted corners, nitro finish; the round map and the rev counter show the car's real position, speed and gear, and the engine sound follows them |
| 7 | 3:00 | Hall | Recessed tracery windows with leaded glass and matching light beams, ground fog, marble, Menger sponge |
| 8 | 3:30 | Core | Folding fractal, ending on a slow zoom into it |
| 9 | 4:00 | Gothic cathedral | Stained glass, light beams, a chrome-pipe organ playing a variation in the manner of Bach's Air, shaking with its notes; 24 singers and their conductor in cassocks and draped surplices, singing, breathing and turning pages |
| 10 | 4:30 | Pinke Geilheit | The title rises letter by letter from pink liquid metal, dripping; grand finale |
| | 5:00 | Credit | (c) Grownz, 2026, then black and exit |

## Run

    demo.exe        fullscreen, Esc quits, +/- volume, F2 photo, F free camera
    demo.exe -w     1280x720 window, resizable

Needs OpenGL 4.5. A pink bar shows while the 15 shaders compile, in parallel where the driver supports it
(about 3 s on the first launch here, a little less once the driver has cached them).

## Photo and free camera

`F2` saves the current moment as `photo<n>.bmp` beside the demo: up to 3840x2160, every pixel shaded, 32 jittered
passes. The picture pauses for a few seconds while it renders.

`F` freezes the demo and lets you fly around: `WASD` move, `Q`/`E` down/up, `Shift` faster, drag with the left
button or use the arrow keys to look, `N`/`B` next/previous scene. `F` again resumes. It also works during the
credits, before the demo exits. The race hides its map and gauges meanwhile. Windows only.

## Updates and releases

From 0.3 on, `demo.exe` asks GitHub at startup for the latest release. A newer `demo.exe` is installed only if
its SHA-256 matches the digest GitHub publishes for it, and runs from the next start. Offline or in a read-only
folder nothing happens. The digest protects the download, not against someone who can publish releases here.
The debug build never updates. Competitions that forbid network access need a build without `src/update.h`.

To release: raise `VERSION` in `src/update.h` (major*1000+minor), build, and publish a release tagged
`v<major>.<minor>` with `demo.exe` attached. Releases are immutable once published.

## Build

Windows (Visual Studio 2022 C++ tools and Python 3):

    .\build.bat            demo.exe
    .\build.bat debug      demo_debug.exe

Debug build keys: Space or `P` pauses, Left/Right seek 5 s, `D` jumps to the next scene, `R` restarts the demo, `1` normals, `2` march steps, `3` ambient occlusion,
`0` final image. `demo_debug.exe -shot` (add `-hd` for 1080p) writes 13 stills, frame timings and `music.wav`;
add `-t=250` to render only that second. `-f=298` starts playback at that second.

Linux (`gcc python3 libx11-dev libgl-dev libasound2-dev`): `sh build.sh`; the program opens fullscreen, `-w`
for a window. `sh packaging/flatpak.sh` builds a Flatpak for SteamOS / Steam Deck. The Linux version is
experimental: it has rendered correctly only in Mesa's software renderer (under WSL's GPU driver the picture stays
black), and sound, live playback and real hardware are untested. It has no photo key, free camera or self-update.

### Packing

Not needed: the limit is 65,536 bytes. To shrink further, link the same object file with
[Crinkler](https://github.com/runestubbe/Crinkler) in place of `link` (not installed or tested here):

    crinkler /ENTRY:entry /SUBSYSTEM:WINDOWS /COMPMODE:SLOW /OUT:demo.exe build\demo.obj kernel32.lib user32.lib gdi32.lib opengl32.lib winmm.lib winhttp.lib bcrypt.lib

## Rendering

- **Three fragment-shader passes**, each a `glRects` call: scene, temporal resolve, post. No meshes,
  vertex buffers or vertex shaders.
- **One program per scene**, compiled from the same source with a `#define`, so the compiler strips the
  other scenes. This cut scene cost by roughly 30 to 75 % with identical images.
- **Over-relaxed sphere tracing** with a safe fallback and distance-relative hit epsilon. Acceleration is per scene: bounding spheres
  (fractals), domain repetition with cell-edge clamping (forest, city), and one scene per pixel.
  It is not a general SDF BVH.
- **Material model:** metallic/roughness, GGX with height-correlated Smith visibility, Schlick Fresnel,
  analytic split-sum image lighting from a procedural sky,
  procedural masonry relief, interior-mapped city windows, thin-film tint, back-lit subsurface term.
  Sphere area lights use the representative-point method.
- **Lighting:** SDF soft shadows, 5-tap SDF ambient occlusion, one traced reflection bounce on smooth
  surfaces. Volumetric shafts test an analytic occluder (window or canopy pattern) instead of marching
  shadow rays, so stained glass colours both the beams and the pools of light. Point-light fog uses the closed-form in-scattering integral.
- **Temporal:** Halton jitter, reprojection from the shader-side camera, Catmull-Rom history, neighbourhood clamp. It also
  upsamples when the adaptive scale drops.
- **Post:** camera motion blur and depth of field in one gather, mip-chain bloom, anamorphic streak,
  chromatic aberration on the snare, ACES, per-scene grade, grain.
- **Night race:** everything that moves lives in street coordinates (distance along the route, offset from its centre), and
  distance and speed are closed-form, so map, gauges, sound and seeking need no simulation state. The road plane is
  intersected analytically; only the nearest car runs the detailed distance field. Moving cars carry their own motion
  into the temporal pass and the motion blur; the map and gauges are drawn after both, so they stay sharp.
- **Transitions:** the last bar of a scene dissolves into the next. Each pixel shades only one of the two.
- **Choir:** the surplices are real cloth simulations (Blender, offline), stored as about 3,000 quantised 3D cosine waves
  (3.8 KB) and turned back into distance volumes at start-up. A shader pass per slice adds fine pleats, sleeves, hood,
  eight heads and the hands, and writes two 3D textures (about 165 MB of video memory). A figure then costs three texture reads.
- **Title:** the lettering outlines are polygons, baked once into a 2D distance texture and extruded
  with a ridged profile.

## Performance

GPU time per 1920x1080 frame on an RTX 3090, from 13 stills: 3 to 13 ms. The reef, title and forest
(12 to 13 ms) are the heaviest; the night race and the choir take about 9 ms. An RTX 3060 has not been tested. A GPU timer lowers the shading resolution (down to 50 %)
when a frame passes 15 ms. Shading is capped near 1080p and temporally upsampled above that.

## Audio

`synth.h` renders all 306 s into memory before playback (48 kHz stereo).

- Kick (swept sine), snare, Euclidean hi-hats, saw+sub bass through a state-variable filter, detuned
  saw pad, FM bell arpeggio, PWM lead, pipe organ and tower bell, risers, impacts, wind, bubbles, drips,
  car engine, tyres and passing traffic.
  Sawtooths are band-limited with PolyBLEP.
- Sidechain ducking, ping-pong delay, Schroeder reverb (8 combs, 2 all-passes per side), soft clip.
- Am-F-C-G, with a different arrangement for each scene.

The sound card position is the master clock (untested on Linux). The shader's kick and snare envelopes come from the same
pattern functions that trigger the drums.

## Making-of: size against quality

- Cameras live in GLSL, so reprojection needs no matrix code or uploads.
- One common shader chunk is passed to every program as the first source string.
- No CRT: own sine, exp2 and PRNG; `memset`/`memcpy` are four lines.
- `pack.py` strips comments and whitespace from the GLSL, shortens its names, then packs it (94 KB, with 52 KB of cloth data, to 29 KB) with a small
  context-mixing arithmetic coder: nine predictors blended by a tiny neural mixer. `src/unpack.h` undoes it at startup
  on both platforms and replaced MSZIP from `cabinet.dll`; that is what made room for the race.
- Audio is precomputed, so there is no streaming thread or ring buffer on Windows.

## Layout

    src/common.glsl  uniforms, timeline, cameras
    src/scene.frag   SDF scenes, materials, lighting, volumetrics
    src/taa.frag     temporal resolve
    src/post.frag    post stack
    src/text.frag    title lettering
    src/bake.frag    the choir's figures, baked into 3D textures
    src/cloth.bin    the simulated surplices, made by tools/choir_cloth.py
    src/synth.h      music and sound effects
    src/unpack.h     shader text decompressor
    src/demo.h       GL setup and frame loop (portable)
    src/main_win.c   Win32 host          src/main_linux.c  X11/ALSA host

## References

- Black hole: [James, von Tunzelmann, Franklin, Thorne (2015)](https://arxiv.org/abs/1502.03808), the Interstellar
  renderer. Thin disk, no Doppler shift, as in the film. This version is a non-spinning (Schwarzschild) hole;
  the film's images used spin 0.6.
- Traffic: [The Fifth Element](https://theasc.com/articles/fantastic-voyage-creating-the-futurescape-for-the-fifth-element).
- Fish: [Moorish idol](https://wikipedia.com/wiki/Moorish_idol),
  [clownfish](https://www.floridamuseum.ufl.edu/discover-fish/species-profiles/clown-anemonefish/).
  Scale: 1 unit = 25 cm.
- Organ: [Hildesheim cathedral organ](https://www.dom-hildesheim.de/en/music/the-cathedral-organ/external-appearance-of-the-cathedral-organs/).
- Glass: [Richter's Cologne window](https://publicdelivery.org/gerhard-richter-cathedral/),
  [Chartres](https://www.worldhistory.org/article/1277/the-stained-glass-windows-of-chartres-cathedral/).

## Not done

No rasterised or meshlet geometry, multiple importance sampling, SSGI or voxel cone tracing, clearcoat or
anisotropy, per-object motion blur outside the race, FXAA/SMAA fallback.
