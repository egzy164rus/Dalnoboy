#!/usr/bin/env python3
"""
Процедурный генератор текстур игры "ЕвроРейс" (Euro Haul).
Все текстуры рисуются с нуля (numpy + Pillow) — внешних ресурсов не используется.
Запуск:  python3 tools/gen_textures.py
Результат: game/assets/textures/*.png
"""
import os, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'game', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
RNG = np.random.default_rng(20261224)


# ----------------------------------------------------------------------------- noise
def tile_noise(n, beta=2.0, rng=RNG, lowcut=0.0, highcut=1.0):
    """Periodic fractal noise via spectral synthesis, normalised to 0..1."""
    w = rng.standard_normal((n, n))
    f = np.fft.fft2(w)
    fx = np.fft.fftfreq(n)[:, None]
    fy = np.fft.fftfreq(n)[None, :]
    r = np.sqrt(fx * fx + fy * fy)
    r[0, 0] = 1.0
    amp = 1.0 / np.power(r, beta / 2.0)
    mask = (r >= lowcut) & (r <= highcut)
    amp = np.where(mask, amp, 0.0)
    amp[0, 0] = 0.0
    out = np.real(np.fft.ifft2(f * amp))
    out -= out.min()
    out /= (out.max() + 1e-9)
    return out


def tile_noise_xy(nx, ny, beta=2.0, rng=RNG, lowcut=0.0, highcut=1.0):
    w = rng.standard_normal((ny, nx))
    f = np.fft.fft2(w)
    fx = np.fft.fftfreq(nx)[None, :]
    fy = np.fft.fftfreq(ny)[:, None]
    r = np.sqrt(fx * fx + fy * fy)
    r[0, 0] = 1.0
    amp = 1.0 / np.power(r, beta / 2.0)
    mask = (r >= lowcut) & (r <= highcut)
    amp = np.where(mask, amp, 0.0)
    amp[0, 0] = 0.0
    out = np.real(np.fft.ifft2(f * amp))
    out -= out.min()
    out /= (out.max() + 1e-9)
    return out


def fbm(n, base=2, octaves=6, gain=0.5, rng=RNG):
    """Tileable value-noise fBm built from upsampled random grids."""
    out = np.zeros((n, n))
    amp = 1.0
    tot = 0.0
    res = base
    for _ in range(octaves):
        g = rng.random((res, res))
        g = np.concatenate([g, g[:1, :]], 0)
        g = np.concatenate([g, g[:, :1]], 1)
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((n + n // res, n + n // res), Image.BICUBIC)
        a = np.asarray(im, dtype=np.float32) / 255.0
        off = n // res // 2
        a = a[off:off + n, off:off + n]
        if a.shape != (n, n):
            a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC), dtype=np.float32) / 255.0
        out += a * amp
        tot += amp
        amp *= gain
        res *= 2
    out /= tot
    out -= out.min()
    out /= (out.max() + 1e-9)
    return out


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


def normal_from_height(h, strength=2.0, wrap=True):
    """Height 0..1 -> tangent space normal map (uint8 RGB, OpenGL convention)."""
    if wrap:
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
        dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    else:
        dx = np.gradient(h, axis=1)
        dy = np.gradient(h, axis=0)
    # image y goes down, texture v goes up -> flip dy
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1)
    return np.clip((n * 0.5 + 0.5) * 255, 0, 255).astype(np.uint8)


def save(name, arr, mode=None):
    if isinstance(arr, Image.Image):
        im = arr
    else:
        a = np.clip(arr, 0, 255).astype(np.uint8)
        im = Image.fromarray(a, mode)
    p = os.path.join(OUT, name)
    im.save(p, optimize=True)
    print('  wrote', name, im.size)


def height_to_rgb(h, lo, hi):
    """height 0..1 -> colour ramp between two rgb tuples."""
    lo = np.array(lo, dtype=np.float32)
    hi = np.array(hi, dtype=np.float32)
    return lo[None, None, :] + (hi - lo)[None, None, :] * h[..., None]


def get_font(size, bold=False):
    cands = [
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ]
    for c in cands:
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


# ----------------------------------------------------------------------------- asphalt
def gen_asphalt():
    # Асфальт: мелкое зерно щебня, тонкие трещины (без контурных колец), мягкие заплаты, масляные пятна.
    print('asphalt')
    N = 1024
    rng = np.random.default_rng(11)
    fine = tile_noise(N, 0.2, rng, lowcut=0.12, highcut=0.9)
    mid = tile_noise(N, 1.6, rng, lowcut=0.004, highcut=0.08)
    big = tile_noise(N, 2.6, rng, lowcut=0.0005, highcut=0.012)
    grains = (rng.random((N, N)) > 0.93).astype(np.float32) * rng.random((N, N))
    grains = np.asarray(Image.fromarray((grains * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)), dtype=np.float32) / 255.0

    base = 0.25 + 0.09 * (fine - 0.5) + 0.04 * (mid - 0.5) + 0.03 * (big - 0.5)   # сухой асфальт ~0,25 sRGB (с сильным солнцем светлый albedo выбеливает кадр)
    base += grains * 0.10

    # трещины: тонкие извилистые линии с ответвлениями, нарисованы с обёрткой по краям (тайлинг)
    cr = Image.new('L', (N, N), 0)
    dr = ImageDraw.Draw(cr)
    def walk(x, y, ang, steps, width):
        for _ in range(steps):
            ang += (rng.random() - 0.5) * 0.7
            nx, ny = x + np.cos(ang) * 6, y + np.sin(ang) * 6
            for ox in (-N, 0, N):
                for oy in (-N, 0, N):
                    dr.line([(x + ox, y + oy), (nx + ox, ny + oy)], fill=255, width=width)
            x, y = nx, ny
            if rng.random() < 0.04 and width > 1:
                walk(x, y, ang + (rng.random() - 0.5) * 2.0, int(rng.integers(4, 12)), 1)
    for _ in range(9):
        walk(rng.random() * N, rng.random() * N, rng.random() * 6.28, int(rng.integers(20, 60)), 2)
    cracks = np.asarray(cr.filter(ImageFilter.GaussianBlur(0.9)), dtype=np.float32) / 255.0
    cracks = np.clip(cracks * 1.6, 0, 1)

    # заплаты: мягкие прямоугольники, чуть светлее/темнее, почти без шва
    d = Image.new('L', (N, N), 0)
    dr2 = ImageDraw.Draw(d)
    for _ in range(3):
        x0, y0 = [int(v) for v in rng.integers(0, N, 2)]
        w, h = int(rng.integers(180, 380)), int(rng.integers(120, 260))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                dr2.rectangle([x0 + ox, y0 + oy, x0 + w + ox, y0 + h + oy], fill=int(rng.integers(120, 255)))
    patches = np.asarray(d.filter(ImageFilter.GaussianBlur(10)), dtype=np.float32) / 255.0
    seam = np.clip(np.abs(np.gradient(patches)[0]) * 5 + np.abs(np.gradient(patches)[1]) * 5, 0, 1) * 0.5

    col = base[..., None] * np.array([1.0, 0.985, 0.96])[None, None, :]
    col *= (1.0 - 0.035 * patches[..., None]) * (1.0 + 0.015 * (rng.random((N, 1)).astype(np.float32) - 0.5))
    col *= (1.0 - 0.45 * cracks[..., None])
    col += 0.015 * seam[..., None]
    stain = smoothstep(0.58, 0.82, tile_noise(N, 2.5, rng, lowcut=0.002, highcut=0.02))
    col *= (1.0 - 0.06 * stain[..., None])
    col = np.clip(col, 0, 1)
    save('asphalt.jpg', col * 255)

    h = 0.55 + 0.30 * (fine - 0.5) + 0.10 * grains - 0.45 * cracks - 0.10 * seam + 0.04 * mid
    save('asphalt_n.jpg', normal_from_height(h, 2.5))

    rough = 0.86 - 0.05 * (fine - 0.5) + 0.015 * (mid - 0.5) - 0.20 * cracks
    pud = tile_noise(N, 2.6, rng, lowcut=0.0008, highcut=0.016)
    pud = smoothstep(0.44, 0.64, pud)
    polish = 0.5 + 0.5 * tile_noise(N, 2.8, rng, lowcut=0.0005, highcut=0.006)
    # glTF/three.js: R = AO, G = roughness, B = metalness (лужи и полировка здесь не нужны: их даёт шейдер patchRoad)
    orm = np.stack([np.ones_like(rough), np.clip(rough, 0, 1), np.zeros_like(rough)], -1)
    save('asphalt_orm.jpg', orm * 255)


def gen_asphalt_extra():
    """Road paint mask (worn) and tyre streak strip."""
    print('road paint')
    N = 512
    rng = np.random.default_rng(12)
    wear = fbm(N, 4, 5, 0.55, rng)
    chips = (rng.random((N, N)) > 0.82).astype(np.float32)
    a = smoothstep(0.18, 0.5, wear + 0.15) * (1 - 0.5 * chips)
    col = np.ones((N, N, 3)) * np.array([0.93, 0.93, 0.9])[None, None, :]
    # dirt on paint
    dirt = fbm(N, 3, 4, 0.5, rng)
    col *= (0.86 + 0.14 * dirt)[..., None]
    rgba = np.dstack([col, a]) * 255
    save('paint.png', rgba.astype(np.uint8), 'RGBA')


# ----------------------------------------------------------------------------- terrain
def gen_grass():
    print('grass')
    N = 512
    rng = np.random.default_rng(21)
    fine = tile_noise(N, 0.3, rng, lowcut=0.1, highcut=0.8)
    blades = np.zeros((N, N), dtype=np.float32)
    im = Image.new('L', (N, N), 0)
    dr = ImageDraw.Draw(im)
    for _ in range(9000):
        x, y = rng.integers(0, N, 2)
        l = rng.integers(4, 12)
        ang = rng.random() * math.pi * 2
        v = int(rng.integers(90, 255))
        dx, dy = math.cos(ang) * l, math.sin(ang) * l
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                dr.line([x + ox, y + oy, x + ox + dx, y + oy + dy], fill=v, width=1)
    blades = np.asarray(im.filter(ImageFilter.GaussianBlur(0.4)), dtype=np.float32) / 255.0
    big = fbm(N, 3, 5, 0.55, rng)
    mid = fbm(N, 8, 3, 0.5, rng)
    g = 0.42 + 0.35 * blades + 0.2 * (fine - 0.5)
    green = np.array([0.20, 0.33, 0.10])
    dry = np.array([0.47, 0.45, 0.22])
    lush = np.array([0.13, 0.30, 0.08])
    t = smoothstep(0.35, 0.75, big)[..., None]
    col = lush * (1 - t) + dry * t
    col = col * (0.55 + 0.75 * g[..., None]) * (0.85 + 0.3 * mid[..., None])
    col = np.clip(col, 0, 1)
    save('grass.jpg', col * 255)
    save('grass_n.jpg', normal_from_height(0.3 + 0.6 * blades + 0.1 * fine, 4.0))


def gen_gravel():
    print('gravel')
    N = 512
    rng = np.random.default_rng(22)
    h = np.zeros((N, N), dtype=np.float32)
    col = np.zeros((N, N, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:N, 0:N]
    # scatter stones
    cnt = 1500
    cx, cy = rng.random(cnt) * N, rng.random(cnt) * N
    cr = 3 + rng.random(cnt) ** 2 * 9
    tone = 0.35 + rng.random(cnt) * 0.4
    warm = rng.random(cnt)
    base_h = tile_noise(N, 1.2, rng, lowcut=0.004, highcut=0.1)
    h[:] = base_h * 0.3
    col[:] = np.array([0.36, 0.33, 0.29])[None, None, :] * (0.7 + 0.5 * base_h[..., None])
    for i in range(cnt):
        r = cr[i]
        x0, x1 = int(cx[i] - r - 1), int(cx[i] + r + 2)
        y0, y1 = int(cy[i] - r - 1), int(cy[i] + r + 2)
        xs = np.arange(x0, x1)
        ys = np.arange(y0, y1)
        X, Y = np.meshgrid(xs, ys)
        d = np.sqrt((X - cx[i]) ** 2 + (Y - cy[i]) ** 2) / r
        m = d < 1.0
        if not m.any():
            continue
        prof = np.sqrt(np.clip(1 - d * d, 0, 1)) * (0.6 + 0.4 * (r / 12))
        iy, ix = (Y % N)[m], (X % N)[m]
        upd = prof[m] > h[iy, ix]
        iy, ix = iy[upd], ix[upd]
        h[iy, ix] = prof[m][upd]
        t = tone[i]
        c = np.array([t, t * (0.92 + 0.1 * warm[i]), t * (0.82 + 0.14 * warm[i])])
        # simple lambert shading by position inside stone
        shade = 0.75 + 0.25 * (1 - d[m][upd])
        col[iy, ix] = c * shade[:, None] if hasattr(shade, 'shape') else c * shade
    col = np.asarray(Image.fromarray(np.clip(col * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5)), dtype=np.float32) / 255.0
    save('gravel.jpg', col * 255)
    save('gravel_n.jpg', normal_from_height(h, 6.0))


def gen_dirt():
    print('dirt')
    N = 512
    rng = np.random.default_rng(23)
    a = fbm(N, 3, 6, 0.55, rng)
    b = tile_noise(N, 1.2, rng, lowcut=0.01, highcut=0.2)
    c = tile_noise(N, 0.4, rng, lowcut=0.2, highcut=0.9)
    col = height_to_rgb(a * 0.7 + b * 0.3, (0.20, 0.15, 0.10), (0.46, 0.37, 0.27))
    col *= (0.85 + 0.25 * c[..., None])
    save('dirt.jpg', col * 255)
    save('dirt_n.jpg', normal_from_height(a * 0.5 + b * 0.4 + c * 0.1, 5.0))


def gen_rock():
    print('rock')
    N = 512
    rng = np.random.default_rng(24)
    base = fbm(N, 3, 6, 0.6, rng)
    strata = tile_noise(N, 2.4, rng, lowcut=0.002, highcut=0.02)
    y, x = np.mgrid[0:N, 0:N]
    sv = np.sin((y / N * 9 + (strata - 0.5) * 3.0) * math.pi * 2) * 0.5 + 0.5
    cracks = tile_noise(N, 2.0, rng, lowcut=0.004, highcut=0.05)
    crack = 1 - smoothstep(0.0, 0.03, np.abs(cracks - 0.5))
    h = base * 0.7 + sv * 0.25 - crack * 0.35
    fine = tile_noise(N, 0.8, rng, lowcut=0.05, highcut=0.5)
    col = height_to_rgb(np.clip(h * 0.8 + 0.2 * fine, 0, 1), (0.17, 0.16, 0.15), (0.52, 0.50, 0.47))
    lich = smoothstep(0.6, 0.8, fbm(N, 4, 4, 0.5, rng))
    col = col * (1 - 0.4 * lich[..., None]) + np.array([0.42, 0.42, 0.26]) * 0.4 * lich[..., None]
    save('rock.jpg', np.clip(col, 0, 1) * 255)
    save('rock_n.jpg', normal_from_height(h, 6.0))


def gen_snow():
    print('snow')
    N = 512
    rng = np.random.default_rng(25)
    a = fbm(N, 3, 6, 0.55, rng)
    b = tile_noise(N, 0.6, rng, lowcut=0.08, highcut=0.8)
    spark = (rng.random((N, N)) > 0.985).astype(np.float32)
    col = height_to_rgb(a, (0.78, 0.83, 0.92), (0.97, 0.98, 1.0)) * (0.94 + 0.08 * b[..., None])
    col += spark[..., None] * 0.3
    save('snow.jpg', np.clip(col, 0, 1) * 255)
    save('snow_n.jpg', normal_from_height(a * 0.6 + b * 0.4, 3.0))


# ----------------------------------------------------------------------------- facades
def gen_brick():
    print('brick')
    W, H = 512, 512
    rng = np.random.default_rng(31)
    bw, bh = 64, 32          # 8 bricks x 16 rows
    rows, cols = H // bh, W // bw
    mortar = 3
    col = np.zeros((H, W, 3), dtype=np.float32)
    h = np.zeros((H, W), dtype=np.float32)
    base_mortar = np.array([0.62, 0.60, 0.55])
    col[:] = base_mortar
    h[:] = 0.2
    pal = np.array([[0.55, 0.27, 0.18], [0.60, 0.33, 0.22], [0.48, 0.24, 0.17], [0.64, 0.40, 0.27], [0.42, 0.22, 0.17], [0.58, 0.36, 0.28]])
    for r in range(rows):
        off = (bw // 2) if r % 2 else 0
        for c in range(cols + 1):
            x0 = c * bw + off
            y0 = r * bh
            colour = pal[rng.integers(0, len(pal))] * (0.88 + 0.24 * rng.random())
            jit = (rng.random() - 0.5) * 1.5
            for xx in range(bw - mortar):
                for yy in range(bh - mortar):
                    px = (x0 + xx) % W
                    py = (y0 + yy + int(jit)) % H
                    edge = min(xx, bw - mortar - 1 - xx, yy, bh - mortar - 1 - yy)
                    hh = 0.6 + 0.4 * min(1.0, edge / 3.0)
                    h[py, px] = hh
                    col[py, px] = colour * (0.85 + 0.15 * hh)
    fine = tile_noise(512, 0.6, rng, lowcut=0.1, highcut=0.8) if W == H else None
    noise = rng.random((H, W)).astype(np.float32)
    col *= (0.86 + 0.2 * noise[..., None])
    stain = fbm(512, 3, 5, 0.55, rng)
    col *= (0.72 + 0.4 * stain[..., None])
    lich = smoothstep(0.66, 0.8, fbm(512, 6, 4, 0.5, rng))
    col = col * (1 - 0.35 * lich[..., None]) + np.array([0.6, 0.6, 0.55]) * 0.35 * lich[..., None]
    h = h * (0.85 + 0.15 * noise)
    save('brick.jpg', np.clip(col, 0, 1) * 255)
    save('brick_n.jpg', normal_from_height(h, 4.0))


def gen_plaster():
    print('plaster')
    N = 512
    rng = np.random.default_rng(32)
    a = fbm(N, 3, 6, 0.55, rng)
    b = tile_noise(N, 0.6, rng, lowcut=0.1, highcut=0.8)
    streak = tile_noise(N, 2.6, rng, lowcut=0.001, highcut=0.02)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((N, N // 8)).resize((N, N), Image.BICUBIC), dtype=np.float32) / 255.0
    col = height_to_rgb(a * 0.6 + 0.2 * b + 0.2 * streak, (0.62, 0.60, 0.55), (0.90, 0.88, 0.82))
    crack_src = tile_noise(N, 2.2, rng, lowcut=0.004, highcut=0.04)
    crack = (1 - smoothstep(0.0, 0.01, np.abs(crack_src - 0.5))) * smoothstep(0.5, 0.7, fbm(N, 4, 3, 0.5, rng))
    col *= (1 - 0.4 * crack[..., None])
    save('plaster.jpg', np.clip(col, 0, 1) * 255)
    save('plaster_n.jpg', normal_from_height(a * 0.4 + b * 0.5 - crack * 0.3, 3.0))


def gen_roof():
    print('roof tiles')
    W, H = 512, 512
    rng = np.random.default_rng(33)
    tw, th = 32, 64
    rows, cols = H // th, W // tw
    col = np.zeros((H, W, 3), dtype=np.float32)
    h = np.zeros((H, W), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    r_idx = yy // th
    xo = (xx + (r_idx % 2) * (tw // 2)) % tw
    u = xo / tw
    v = (yy % th) / th
    # pantile profile: wave across, overlap down the slope
    wave = 0.5 + 0.5 * np.sin(u * math.pi * 2 * 2)
    overlap = v ** 1.5
    h = 0.25 + 0.45 * wave + 0.3 * overlap
    gap = ((xo < 2) | ((yy % th) < 3)).astype(np.float32)
    h *= (1 - 0.7 * gap)
    t = fbm(512, 4, 4, 0.5, rng)
    base = np.array([0.52, 0.25, 0.17])
    col[:] = base[None, None, :] * (0.75 + 0.5 * h[..., None]) * (0.8 + 0.4 * t[..., None])
    moss = smoothstep(0.6, 0.82, fbm(512, 5, 4, 0.5, rng)) * (1 - v * 0.5)
    col = col * (1 - 0.5 * moss[..., None]) + np.array([0.22, 0.3, 0.12]) * 0.5 * moss[..., None]
    col *= (1 - 0.6 * gap[..., None])
    save('roof.jpg', np.clip(col, 0, 1) * 255)
    save('roof_n.jpg', normal_from_height(h, 5.0))


def gen_concrete():
    print('concrete')
    N = 512
    rng = np.random.default_rng(34)
    a = fbm(N, 3, 6, 0.55, rng)
    b = tile_noise(N, 0.5, rng, lowcut=0.1, highcut=0.8)
    holes = (rng.random((N, N)) > 0.992).astype(np.float32)
    holes = np.asarray(Image.fromarray((holes * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.3)), dtype=np.float32) / 255.0
    y, x = np.mgrid[0:N, 0:N]
    panel = (((y % 256) < 2) | ((x % 512) < 2)).astype(np.float32)
    streak = tile_noise(N, 2.4, rng, lowcut=0.001, highcut=0.02)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((N // 8, N)).resize((N, N), Image.BICUBIC), dtype=np.float32) / 255.0
    col = height_to_rgb(a * 0.7 + b * 0.3, (0.40, 0.40, 0.39), (0.66, 0.65, 0.62))
    col *= (1 - 0.35 * holes[..., None]) * (1 - 0.5 * panel[..., None]) * (0.8 + 0.3 * streak[..., None])
    save('concrete.jpg', np.clip(col, 0, 1) * 255)
    save('concrete_n.jpg', normal_from_height(a * 0.5 + b * 0.3 - holes * 0.8 - panel * 0.6, 3.0))


def gen_metal():
    print('corrugated metal / containers')
    N = 512
    rng = np.random.default_rng(35)
    y, x = np.mgrid[0:N, 0:N]
    u = (x % 32) / 32.0
    rib = 0.5 + 0.5 * np.clip((np.cos((u - 0.5) * math.pi * 2) * 1.8), -1, 1)
    h = rib
    rust_n = fbm(N, 4, 6, 0.55, rng)
    streak = tile_noise(N, 2.2, rng, lowcut=0.002, highcut=0.03)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((N // 10, N)).resize((N, N), Image.BICUBIC), dtype=np.float32) / 255.0
    rust = smoothstep(0.56, 0.75, rust_n * 0.6 + streak * 0.4)
    grime = fbm(N, 3, 4, 0.5, rng)
    lum = 0.78 + 0.22 * rib - 0.25 * grime * (1 - rib)
    # white-ish base so that material colour can tint it
    col = np.stack([lum, lum, lum], -1) * (1 - rust[..., None]) + np.array([0.40, 0.22, 0.11]) * rust[..., None]
    save('metal_corr.jpg', np.clip(col, 0, 1) * 255)
    save('metal_corr_n.jpg', normal_from_height(h, 6.0))
    # smooth painted metal with rust spots (for guards / truck lower panels grime)
    spots = smoothstep(0.6, 0.8, fbm(N, 4, 6, 0.55, rng) * 0.7 + streak * 0.3)
    lum2 = 0.9 - 0.12 * grime
    col2 = np.stack([lum2, lum2, lum2], -1) * (1 - spots[..., None]) + np.array([0.45, 0.25, 0.12]) * spots[..., None]
    save('metal_worn.jpg', np.clip(col2, 0, 1) * 255)


def gen_wood():
    print('wood')
    N = 512
    rng = np.random.default_rng(36)
    y, x = np.mgrid[0:N, 0:N]
    warp = tile_noise(N, 2.4, rng, lowcut=0.001, highcut=0.02)
    g = np.sin((y / N * 40 + warp * 5) * math.pi * 2) * 0.5 + 0.5
    fine = tile_noise(N, 1.0, rng, lowcut=0.02, highcut=0.3)
    planks = ((x % 128) < 3).astype(np.float32)
    col = height_to_rgb(g * 0.5 + fine * 0.5, (0.22, 0.15, 0.09), (0.50, 0.37, 0.23))
    col *= (1 - 0.7 * planks[..., None])
    save('wood.jpg', np.clip(col, 0, 1) * 255)
    save('wood_n.jpg', normal_from_height(g * 0.3 + fine * 0.3 - planks * 0.8, 4.0))


def gen_cobble():
    print('cobblestone')
    N = 512
    rng = np.random.default_rng(37)
    rows = 16
    rh = N // rows
    h = np.zeros((N, N), dtype=np.float32)
    col = np.zeros((N, N, 3), dtype=np.float32)
    col[:] = np.array([0.13, 0.12, 0.10])
    h[:] = 0.0
    for r in range(rows):
        n = rng.integers(9, 12)
        off = rng.integers(0, N)
        widths = rng.random(n)
        widths = widths / widths.sum() * N
        x0 = off
        y0 = r * rh
        for i in range(n):
            w = int(widths[i])
            tone = 0.30 + rng.random() * 0.25
            for xx in range(w - 3):
                for yy in range(rh - 3):
                    px = (x0 + xx) % N
                    py = (y0 + yy + 1) % N
                    ex = min(xx, w - 4 - xx)
                    ey = min(yy, rh - 4 - yy)
                    e = min(1.0, ex / 3.0, ey / 3.0)
                    h[py, px] = 0.35 + 0.65 * math.sqrt(max(0, e))
                    sh = 0.6 + 0.4 * math.sqrt(max(0, e))
                    col[py, px] = np.array([tone, tone * 0.97, tone * 0.92]) * sh
            x0 += w
    noise = rng.random((N, N)).astype(np.float32)
    col *= (0.85 + 0.25 * noise[..., None])
    moss = smoothstep(0.55, 0.8, fbm(N, 5, 4, 0.5, rng)) * (1 - smoothstep(0.2, 0.5, h))
    col = col * (1 - moss[..., None]) + np.array([0.2, 0.3, 0.1]) * moss[..., None]
    save('cobble.jpg', np.clip(col, 0, 1) * 255)
    save('cobble_n.jpg', normal_from_height(h, 5.0))


def gen_window_atlas():
    """Facade atlas 1024x1024: 2x2 variants of a 3-storey facade module (brick/plaster done in 3D).
    Here: window sheet (lit/unlit interiors) + wall with windows baked for distant houses."""
    print('windows')
    S = 256
    atlas = Image.new('RGB', (S * 4, S * 2), (0, 0, 0))
    lit = Image.new('RGB', (S * 4, S * 2), (0, 0, 0))
    dr = ImageDraw.Draw(atlas)
    dl = ImageDraw.Draw(lit)
    rng = np.random.default_rng(41)
    for i in range(8):
        cx = (i % 4) * S
        cy = (i // 4) * S
        kind = i
        # frame
        dr.rectangle([cx, cy, cx + S - 1, cy + S - 1], fill=(232, 228, 215))
        m = 22
        # glass: sky reflection gradient
        for y in range(m, S - m):
            t = (y - m) / (S - 2 * m)
            c = (int(52 + 40 * t + 20 * rng.random()), int(64 + 44 * t), int(84 + 46 * t))
            dr.line([cx + m, cy + y, cx + S - m, cy + y], fill=c)
        # interior hints: curtain
        if kind % 3 == 0:
            dr.rectangle([cx + m, cy + m, cx + m + 46, cy + S - m], fill=(150, 130, 105))
            dr.rectangle([cx + S - m - 46, cy + m, cx + S - m, cy + S - m], fill=(150, 130, 105))
        elif kind % 3 == 1:
            dr.rectangle([cx + m, cy + m, cx + S - m, cy + m + 70], fill=(200, 190, 170))  # roller blind half down
        else:
            dr.rectangle([cx + m + 60, cy + S - m - 90, cx + m + 150, cy + S - m], fill=(40, 44, 40))
        # mullions
        dr.rectangle([cx + S // 2 - 5, cy + m, cx + S // 2 + 5, cy + S - m], fill=(232, 228, 215))
        dr.rectangle([cx + m, cy + S // 2 - 5, cx + S - m, cy + S // 2 + 5], fill=(232, 228, 215))
        # sill shadow
        dr.rectangle([cx + m, cy + S - m - 10, cx + S - m, cy + S - m], fill=(30, 32, 38))
        # LIT version
        warm = [(255, 214, 150), (255, 196, 120), (255, 226, 170), (255, 205, 140)][kind % 4]
        dl.rectangle([cx, cy, cx + S - 1, cy + S - 1], fill=(60, 55, 50))
        for y in range(m, S - m):
            t = abs((y - S / 2) / (S / 2 - m))
            f = 1.0 - 0.45 * t
            dl.line([cx + m, cy + y, cx + S - m, cy + y], fill=(int(warm[0] * f), int(warm[1] * f), int(warm[2] * f)))
        if kind % 3 == 0:
            dl.rectangle([cx + m, cy + m, cx + m + 46, cy + S - m], fill=(200, 120, 60))
            dl.rectangle([cx + S - m - 46, cy + m, cx + S - m, cy + S - m], fill=(200, 120, 60))
        elif kind % 3 == 2:
            dl.rectangle([cx + m + 60, cy + S - m - 90, cx + m + 150, cy + S - m], fill=(110, 60, 25))
        dl.rectangle([cx + S // 2 - 5, cy + m, cx + S // 2 + 5, cy + S - m], fill=(40, 34, 30))
        dl.rectangle([cx + m, cy + S // 2 - 5, cx + S - m, cy + S // 2 + 5], fill=(40, 34, 30))
        if kind in (2, 5):   # dark at night
            dl.rectangle([cx + m, cy + m, cx + S - m, cy + S - m], fill=(14, 18, 26))
            dl.rectangle([cx + S // 2 - 5, cy + m, cx + S // 2 + 5, cy + S - m], fill=(40, 40, 44))
            dl.rectangle([cx + m, cy + S // 2 - 5, cx + S - m, cy + S // 2 + 5], fill=(40, 40, 44))
    atlas.save(os.path.join(OUT, 'windows.jpg'), quality=90)
    lit.save(os.path.join(OUT, 'windows_lit.jpg'), quality=90)
    print('  wrote windows.jpg, windows_lit.jpg')


def gen_facade_sheets():
    """Three 1024x1024 painted facade sheets for houses seen from near: brick & plaster walls,
    real windows painted with depth, shutters, doors. Used on full 3D houses as wall texture."""
    print('facades')
    rng = np.random.default_rng(51)
    wall_kinds = [
        # (wall colour base, type)
        ((0.62, 0.36, 0.26), 'brick'),
        ((0.86, 0.80, 0.66), 'plaster'),
        ((0.80, 0.72, 0.58), 'plaster'),
    ]
    brick = np.asarray(Image.open(os.path.join(OUT, 'brick.jpg')).resize((1024, 1024)), dtype=np.float32) / 255.0
    plaster = np.asarray(Image.open(os.path.join(OUT, 'plaster.jpg')).resize((1024, 1024)), dtype=np.float32) / 255.0
    win = Image.open(os.path.join(OUT, 'windows.jpg'))
    W = 1024
    for vi, (wc, kind) in enumerate(wall_kinds):
        if kind == 'brick':
            wall = brick * (np.array(wc) / np.array([0.55, 0.27, 0.18]))
        else:
            wall = plaster * np.array(wc)
        im = Image.fromarray(np.clip(wall * 255, 0, 255).astype(np.uint8))
        dr = ImageDraw.Draw(im)
        # darkening towards the ground (splash dirt)
        arr = np.asarray(im, dtype=np.float32)
        yy = np.linspace(0, 1, W)[:, None, None]
        arr *= (1 - 0.28 * smoothstep(0.78, 1.0, yy))
        im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
        dr = ImageDraw.Draw(im)
        rows = 3
        cols = 3 if vi != 2 else 2
        for r in range(rows):
            for c in range(cols):
                ww, wh = 150, 210
                x0 = int((c + 0.5) * W / cols - ww / 2)
                y0 = int((r + 0.28) * W / rows)
                if r == rows - 1 and c == cols // 2 and vi == 1:
                    # door
                    dr.rectangle([x0 + 5, y0 - 10, x0 + ww - 5, W - 8], fill=(86, 52, 32))
                    dr.rectangle([x0 + 22, y0 + 10, x0 + ww - 22, y0 + 120], fill=(40, 50, 60))
                    dr.ellipse([x0 + ww - 34, y0 + 150, x0 + ww - 16, y0 + 168], fill=(200, 170, 90))
                    dr.rectangle([x0 - 20, W - 8, x0 + ww + 20, W - 1], fill=(120, 118, 112))
                    continue
                variant = int(rng.integers(0, 8))
                wimg = win.crop(((variant % 4) * 256, (variant // 4) * 256, (variant % 4) * 256 + 256, (variant // 4) * 256 + 256)).resize((ww, wh), Image.LANCZOS)
                # reveal shadow
                dr.rectangle([x0 - 7, y0 - 7, x0 + ww + 7, y0 + wh + 7], fill=(40, 30, 26) if kind == 'brick' else (150, 140, 122))
                im.paste(wimg, (x0, y0))
                # sill
                dr.rectangle([x0 - 12, y0 + wh, x0 + ww + 12, y0 + wh + 12], fill=(190, 186, 176))
                dr.rectangle([x0 - 12, y0 + wh + 12, x0 + ww + 12, y0 + wh + 16], fill=(70, 66, 60))
                if kind == 'brick' and vi == 0:
                    # white glazing bars and flower box on some windows
                    if r == 0 and c % 2 == 0:
                        dr.rectangle([x0 - 8, y0 + wh + 2, x0 + ww + 8, y0 + wh + 30], fill=(92, 58, 40))
                        for k in range(26):
                            fx = x0 - 6 + rng.random() * (ww + 12)
                            fy = y0 + wh - 8 + rng.random() * 12
                            cc = [(210, 40, 60), (240, 220, 90), (220, 120, 170), (255, 255, 255)][int(rng.integers(0, 4))]
                            dr.ellipse([fx - 5, fy - 5, fx + 5, fy + 5], fill=cc)
                            dr.ellipse([fx - 4, fy + 2, fx + 6, fy + 12], fill=(50, 110, 40))
        # drain pipe at right edge
        dr.rectangle([W - 22, 0, W - 8, W], fill=(60, 62, 66))
        im.save(os.path.join(OUT, 'facade_%d.jpg' % vi), quality=88)
        print('  wrote facade_%d.jpg' % vi)


# ----------------------------------------------------------------------------- vegetation / sprites
def gen_tree():
    print('trees')
    rng = np.random.default_rng(61)
    # --- foliage card (deciduous): cluster of leaves with alpha
    N = 256
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for _ in range(1400):
        # radial cluster
        while True:
            x, y = rng.random() * 2 - 1, rng.random() * 2 - 1
            if x * x + y * y < 1:
                break
        rr = math.sqrt(x * x + y * y)
        cx, cy = N / 2 + x * N * 0.47, N / 2 + y * N * 0.47
        r = 3 + rng.random() * 5
        shade = 0.55 + 0.6 * (1 - (y + 1) / 2) * (1 - rr * 0.4) + rng.random() * 0.25
        c = (int(min(255, 62 * shade)), int(min(255, 110 * shade)), int(min(255, 34 * shade)), 255)
        dr.ellipse([cx - r, cy - r * 0.7, cx + r, cy + r * 0.7], fill=c)
    im = im.filter(ImageFilter.GaussianBlur(0.5))
    save('leaf_cluster.png', im)

    # --- conifer branch card (needle spray, points right, origin at left-middle)
    W, H = 256, 128
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.line([0, H // 2, W - 6, H // 2], fill=(70, 50, 32, 255), width=4)
    for i in range(500):
        t = rng.random()
        x = 6 + t * (W - 16)
        spread = (1 - t) * 0.9 + 0.12
        side = -1 if rng.random() < 0.5 else 1
        ln = (8 + rng.random() * 26) * spread * 2
        ang = side * (0.35 + rng.random() * 0.6)
        shade = 0.6 + 0.6 * rng.random()
        c = (int(26 * shade), int(62 * shade), int(40 * shade), 255)
        dr.line([x, H // 2, x + math.cos(ang) * ln, H // 2 + math.sin(ang) * ln], fill=c, width=2)
    im = im.filter(ImageFilter.GaussianBlur(0.4))
    save('pine_branch.png', im)

    # --- bark
    N = 256
    a = fbm(N, 3, 6, 0.55, rng)
    streak = tile_noise(N, 2.0, rng, lowcut=0.002, highcut=0.06)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((N, N // 6)).resize((N, N), Image.BICUBIC), dtype=np.float32) / 255.0
    b = tile_noise(N, 0.8, rng, lowcut=0.05, highcut=0.5)
    h = streak * 0.7 + a * 0.2 + b * 0.1
    col = height_to_rgb(h, (0.07, 0.05, 0.035), (0.36, 0.29, 0.22))
    save('bark.jpg', np.clip(col, 0, 1) * 255)
    save('bark_n.jpg', normal_from_height(h, 6.0))


def gen_grass_card():
    print('grass card')
    rng = np.random.default_rng(62)
    W, H = 256, 128
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for _ in range(150):
        x = rng.random() * W
        hgt = H * (0.35 + 0.65 * rng.random() ** 0.7)
        lean = (rng.random() - 0.5) * 30
        dry = rng.random()
        base = np.array([0.16, 0.30, 0.08]) * (1 - dry) + np.array([0.50, 0.47, 0.22]) * dry
        for s in range(14):
            t0, t1 = s / 14, (s + 1) / 14
            y0 = H - t0 * hgt
            y1 = H - t1 * hgt
            c = base * (0.45 + 0.8 * t1)
            c = tuple(int(min(255, v * 255)) for v in c) + (255,)
            dr.line([x + lean * t0 * t0, y0, x + lean * t1 * t1, y1], fill=c, width=max(1, int(3 * (1 - t0) + 0.5)))
    im = im.filter(ImageFilter.GaussianBlur(0.3))
    save('grass_blades.png', im)


def gen_weather_sprites():
    print('weather sprites')
    rng = np.random.default_rng(71)
    # smoke puff
    N = 128
    y, x = np.mgrid[0:N, 0:N]
    d = np.sqrt((x - N / 2) ** 2 + (y - N / 2) ** 2) / (N / 2)
    n = tile_noise(N, 2.2, rng, lowcut=0.004, highcut=0.06)
    a = np.clip(1 - d, 0, 1) ** 1.5 * (0.5 + 0.8 * n)
    rgba = np.dstack([np.ones((N, N)) * 0.82, np.ones((N, N)) * 0.82, np.ones((N, N)) * 0.84, np.clip(a, 0, 1)])
    save('smoke.png', rgba * 255)
    # spray (wheel mist)
    a2 = np.clip(1 - d, 0, 1) ** 1.2 * (0.4 + 1.0 * tile_noise(N, 1.6, rng, lowcut=0.01, highcut=0.2))
    save('spray.png', np.dstack([np.ones((N, N)) * 0.9, np.ones((N, N)) * 0.92, np.ones((N, N)) * 0.95, np.clip(a2, 0, 1)]) * 255)
    # contact shadow blob
    a3 = np.clip(1 - d, 0, 1) ** 2.0
    save('blob.png', np.dstack([np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N)), a3 * 0.8]) * 255)
    # light glow (for lamps)
    a4 = np.clip(1 - d, 0, 1) ** 2.5
    save('glow.png', np.dstack([np.ones((N, N)), np.ones((N, N)), np.ones((N, N)), a4]) * 255)
    # rain streak
    im = Image.new('RGBA', (32, 128), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for yy in range(128):
        t = yy / 127
        a = int(190 * math.sin(t * math.pi) ** 0.7)
        dr.line([16, yy, 16, yy], fill=(220, 230, 245, a), width=2)
    im = im.filter(ImageFilter.GaussianBlur(0.8))
    save('raindrop.png', im)
    # snowflake
    im = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.ellipse([8, 8, 24, 24], fill=(255, 255, 255, 255))
    for k in range(6):
        a = k * math.pi / 3
        dr.line([16, 16, 16 + math.cos(a) * 13, 16 + math.sin(a) * 13], fill=(255, 255, 255, 255), width=2)
    im = im.filter(ImageFilter.GaussianBlur(1.4))
    save('snowflake.png', im)
    # cloud puff
    N = 256
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for _ in range(60):
        cx = N / 2 + (rng.random() - 0.5) * N * 0.7
        cy = N / 2 + (rng.random() - 0.5) * N * 0.4
        r = N * (0.12 + 0.2 * rng.random())
        dr.ellipse([cx - r, cy - r * 0.8, cx + r, cy + r * 0.8], fill=(255, 255, 255, 255))
    im = im.filter(ImageFilter.GaussianBlur(14))
    a = np.asarray(im, dtype=np.float32)[..., 3] / 255.0
    a *= np.clip(1 - np.sqrt((np.mgrid[0:N, 0:N][0] - N / 2) ** 2 + (np.mgrid[0:N, 0:N][1] - N / 2) ** 2) / (N / 2), 0, 1) ** 0.4
    sh = 0.78 + 0.22 * (1 - np.mgrid[0:N, 0:N][0] / N)
    save('cloud.png', np.dstack([sh, sh, sh, a]) * 255)
    # water normal (tileable ripples)
    N = 256
    h = tile_noise(N, 2.6, rng, lowcut=0.004, highcut=0.05) * 0.7 + tile_noise(N, 2.0, rng, lowcut=0.02, highcut=0.15) * 0.3
    save('water_n.jpg', normal_from_height(h, 5.0))
    # puddle mask 256 (blobby)
    N = 256
    p = tile_noise(N, 2.4, rng, lowcut=0.002, highcut=0.03)
    p = smoothstep(0.45, 0.6, p)
    save('puddle.png', np.dstack([np.ones((N, N)), np.ones((N, N)), np.ones((N, N)), p]) * 255)


# ----------------------------------------------------------------------------- truck & cabin detail textures
def gen_misc():
    print('misc')
    rng = np.random.default_rng(81)
    # plate
    im = Image.new('RGB', (256, 52), (240, 240, 236))
    dr = ImageDraw.Draw(im)
    dr.rectangle([0, 0, 255, 51], outline=(20, 20, 20), width=2)
    dr.rectangle([2, 2, 30, 49], fill=(20, 60, 170))
    dr.text((9, 6), 'D', fill=(255, 255, 255), font=get_font(14, True))
    dr.text((38, 4), 'ER  4827', fill=(15, 15, 15), font=get_font(38, True))
    im.save(os.path.join(OUT, 'plate.jpg'), quality=92)
    # tarp (curtain-side fabric with seams and slight dirt)
    N = 512
    a = fbm(N, 3, 5, 0.5, rng)
    weave = (np.indices((N, N)).sum(0) % 2).astype(np.float32)
    y, x = np.mgrid[0:N, 0:N]
    seam = ((x % 128) < 4).astype(np.float32)
    folds = np.sin(x / N * 26 * math.pi) * 0.5 + 0.5
    col = np.ones((N, N, 3)) * (0.80 + 0.12 * a[..., None] + 0.04 * weave[..., None] - 0.12 * folds[..., None] - 0.25 * seam[..., None])
    low = smoothstep(0.75, 1.0, y / N)
    col *= (1 - 0.35 * low[..., None])
    save('tarp.jpg', np.clip(col, 0, 1) * 255)
    save('tarp_n.jpg', normal_from_height(0.5 * folds + 0.2 * a - seam * 0.5, 3.0))
    # mud/grime overlay (RGB = dirt colour, A = amount; stronger at bottom)
    N = 512
    y, x = np.mgrid[0:N, 0:N]
    grad = smoothstep(0.45, 1.0, y / N)
    n1 = fbm(N, 4, 6, 0.55, rng)
    n2 = tile_noise(N, 1.6, rng, lowcut=0.01, highcut=0.2)
    blot = smoothstep(0.5, 0.75, n1 * 0.6 + n2 * 0.4 + grad * 0.35)
    col = height_to_rgb(n2, (0.16, 0.12, 0.08), (0.42, 0.34, 0.25))
    save('mud.png', np.dstack([col, np.clip(blot * (0.35 + 0.65 * grad), 0, 1)]) * 255)
    # dashboard plastic grain + fine scratches
    N = 512
    g = tile_noise(N, 0.3, rng, lowcut=0.15, highcut=0.9)
    scr = np.zeros((N, N), dtype=np.float32)
    im = Image.new('L', (N, N), 0)
    dr = ImageDraw.Draw(im)
    for _ in range(70):
        x0, y0 = rng.integers(0, N, 2)
        ang = rng.random() * math.pi
        l = rng.integers(10, 70)
        dr.line([x0, y0, x0 + math.cos(ang) * l, y0 + math.sin(ang) * l], fill=int(rng.integers(60, 160)), width=1)
    scr = np.asarray(im, dtype=np.float32) / 255.0
    dust = fbm(N, 3, 4, 0.5, rng)
    lum = 0.33 + 0.07 * g + 0.22 * scr + 0.10 * dust
    save('plastic.jpg', np.dstack([lum, lum, lum * 1.03]) * 255)
    save('plastic_n.jpg', normal_from_height(g * 0.6 - scr * 0.4, 3.0))
    # leather (steering wheel)
    pebble = np.abs(tile_noise(256, 0.2, rng, lowcut=0.2, highcut=0.95) - 0.5) * 2
    lum = 0.16 + 0.12 * pebble
    seam = np.zeros((256, 256), dtype=np.float32)
    im = Image.new('L', (256, 256), 0)
    dr = ImageDraw.Draw(im)
    for k in range(0, 256, 16):
        dr.line([k, 20, k + 8, 30], fill=255, width=2)
        dr.line([k, 226, k + 8, 236], fill=255, width=2)
    seam = np.asarray(im, dtype=np.float32) / 255.0
    col = np.dstack([lum, lum, lum]) * (1 - seam[..., None]) + np.array([0.55, 0.42, 0.25]) * seam[..., None]
    save('leather.jpg', np.clip(col, 0, 1) * 255)
    save('leather_n.jpg', normal_from_height(pebble * 0.5 + seam * 0.5, 4.0))
    # tyre sidewall with lettering
    N = 512
    im = Image.new('RGB', (N, N), (22, 22, 23))
    dr = ImageDraw.Draw(im)
    for r in range(N // 2, 0, -1):
        t = (N / 2 - r) / (N / 2)
        v = int(24 + 10 * math.sin(t * 40) ** 2 + 6 * rng.random())
        dr.ellipse([N / 2 - r, N / 2 - r, N / 2 + r, N / 2 + r], outline=(v, v, v + 1))
    dr.ellipse([40, 40, N - 40, N - 40], outline=(38, 38, 40), width=3)
    dr.ellipse([90, 90, N - 90, N - 90], outline=(38, 38, 40), width=3)
    txt = 'EUROGRIP  REGIONAL H2  315/70 R22.5  '
    f = get_font(26, True)
    for k, ch in enumerate(txt):
        a = -math.pi * 0.95 + k * 0.082
        r = 182
        tx = Image.new('RGBA', (40, 40), (0, 0, 0, 0))
        d2 = ImageDraw.Draw(tx)
        d2.text((4, 2), ch, fill=(74, 74, 76, 255), font=f)
        rot = tx.rotate(-math.degrees(a) - 90, resample=Image.BICUBIC)
        im.paste(rot, (int(N / 2 + math.cos(a) * r - 20), int(N / 2 + math.sin(a) * r - 20)), rot)
    save('tyre_side.jpg', im)
    # tyre tread (u around, v across)
    W, H = 256, 128
    im = Image.new('RGB', (W, H), (26, 26, 27))
    dr = ImageDraw.Draw(im)
    hgt = Image.new('L', (W, H), 200)
    dh = ImageDraw.Draw(hgt)
    for k in range(0, W, 16):
        for lane in range(4):
            y0 = lane * 32
            off = (lane % 2) * 5
            dr.polygon([(k + off, y0 + 3), (k + off + 9, y0 + 3), (k + off + 14, y0 + 29), (k + off + 5, y0 + 29)], fill=(38, 38, 40), outline=(10, 10, 10))
            dh.polygon([(k + off, y0 + 3), (k + off + 9, y0 + 3), (k + off + 14, y0 + 29), (k + off + 5, y0 + 29)], fill=255, outline=40)
        dr.line([k, 62, k, 66], fill=(8, 8, 8))
    for yy in (30, 62, 94):
        dr.rectangle([0, yy, W, yy + 3], fill=(8, 8, 8))
        dh.rectangle([0, yy, W, yy + 3], fill=0)
    im.save(os.path.join(OUT, 'tyre_tread.jpg'), quality=90)
    hh = np.asarray(hgt, dtype=np.float32) / 255.0
    save('tyre_tread_n.jpg', normal_from_height(hh, 5.0))
    # grille mesh
    N = 128
    y, x = np.mgrid[0:N, 0:N]
    m = (((x + (y // 8 % 2) * 4) % 8) < 2) | ((y % 8) < 2)
    v = np.where(m, 0.20, 0.02)
    save('grille.jpg', np.dstack([v, v, v]) * 255)
    # container door / side marking sticker (original livery name)
    im = Image.new('RGB', (512, 128), (235, 235, 230))
    dr = ImageDraw.Draw(im)
    dr.rectangle([0, 0, 511, 14], fill=(230, 120, 20))
    dr.text((22, 26), 'EUROHAUL', fill=(30, 50, 90), font=get_font(66, True))
    dr.text((26, 96), 'LOGISTICS  ·  EUROPE', fill=(90, 100, 110), font=get_font(22, True))
    im.save(os.path.join(OUT, 'logo.png'))
    print('  wrote misc')


def gen_signs():
    print('signs')
    # EU-style blue motorway direction sign (original place names)
    def sign(name, lines, arrow_down=True, width=1024, height=384, bg=(0, 72, 160)):
        im = Image.new('RGB', (width, height), bg)
        dr = ImageDraw.Draw(im)
        dr.rounded_rectangle([8, 8, width - 9, height - 9], radius=22, outline=(255, 255, 255), width=8)
        n = len(lines)
        has_arrow = arrow_down
        # font size chosen so that the widest line fits
        avail_w = width - (56 + (150 if has_arrow else 16))
        fs = int((height - 40) / (n * 1.18))
        widest = max(lines, key=len)
        while fs > 12:
            f = get_font(fs, True)
            if dr.textlength(widest, font=f) <= avail_w:
                break
            fs -= 2
        total = int(n * fs * 1.18)
        y = (height - total) // 2 - int(fs * 0.12)
        for ln in lines:
            dr.text((36, y), ln, fill=(255, 255, 255), font=get_font(fs, True))
            y += int(fs * 1.18)
        if has_arrow:
            ax, ay = width - 96, height - 118
            dr.rectangle([ax - 16, ay - 70, ax + 16, ay + 10], fill=(255, 255, 255))
            dr.polygon([(ax - 55, ay + 5), (ax + 55, ay + 5), (ax, ay + 85)], fill=(255, 255, 255))
        im.save(os.path.join(OUT, name), quality=90)
        print('  wrote', name)
    sign('sign_autobahn.png', ['A7  Nordhafen', 'Rheinfelden  24'])
    sign('sign_ausfahrt.png', ['Ausfahrt', 'Lindau-West  2 km'])
    sign('sign_alps.png', ['B17  Alpenpass', 'Hochtal  9'])
    sign('sign_fjord.png', ['E6  Fjordvej', 'Nordvik  31'])
    sign('sign_dorf.png', ['Dorfkrug', 'Altstadt'], bg=(30, 110, 60))
    sign('sign_port.png', ['Hafen Tor 3', 'Containerterminal'])
    sign('sign_tunnel.png', ['Tunnel Sonnenberg', 'Länge 1 450 m'])
    sign('sign_accident.png', ['Unfall', 'Bitte langsam fahren'], arrow_down=False)
    im = Image.new('RGB', (256, 256), (0, 72, 160))
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([8, 8, 247, 247], radius=20, outline=(255, 255, 255), width=8)
    dr.text((34, 10), 'A', fill=(255, 255, 255), font=get_font(86, True))
    dr.text((34, 96), '7', fill=(255, 255, 255), font=get_font(140, True))
    im.save(os.path.join(OUT, 'sign_a7.png'))
    im = Image.new('RGB', (256, 256), (200, 30, 30))
    dr = ImageDraw.Draw(im)
    dr.ellipse([4, 4, 251, 251], fill=(200, 30, 30))
    dr.ellipse([26, 26, 229, 229], fill=(255, 255, 255))
    dr.text((38, 50), '80', fill=(10, 10, 10), font=get_font(140, True))
    im.save(os.path.join(OUT, 'sign_80.png'))
    im = Image.new('RGB', (256, 256), (255, 255, 255))
    dr = ImageDraw.Draw(im)
    dr.polygon([(128, 6), (250, 128), (128, 250), (6, 128)], fill=(200, 30, 30))
    dr.polygon([(128, 40), (216, 128), (128, 216), (40, 128)], fill=(255, 255, 255))
    dr.line([64, 190, 192, 64], fill=(40, 40, 40), width=22)
    im.save(os.path.join(OUT, 'sign_priority.png'))
    im = Image.new('RGB', (256, 256), (255, 255, 255))
    dr = ImageDraw.Draw(im)
    dr.polygon([(128, 10), (248, 240), (8, 240)], fill=(200, 30, 30))
    dr.polygon([(128, 62), (204, 218), (52, 218)], fill=(255, 255, 255))
    dr.rectangle([116, 100, 140, 180], fill=(20, 20, 20))
    dr.ellipse([110, 180, 146, 216], fill=(20, 20, 20))
    im.save(os.path.join(OUT, 'sign_warn.png'))
    # km marker / delineator post (white with black + red reflector)
    im = Image.new('RGB', (64, 256), (240, 240, 236))
    dr = ImageDraw.Draw(im)
    dr.rectangle([0, 60, 63, 150], fill=(25, 25, 25))
    dr.rectangle([14, 80, 50, 130], fill=(230, 60, 30))
    dr.text((6, 170), '12', fill=(20, 20, 20), font=get_font(44, True))
    im.save(os.path.join(OUT, 'post_km.png'))
    # chevron curve sign
    im = Image.new('RGB', (256, 128), (250, 200, 0))
    dr = ImageDraw.Draw(im)
    for k in range(3):
        x = 30 + k * 75
        dr.polygon([(x, 14), (x + 34, 14), (x + 68, 64), (x + 34, 114), (x, 114), (x + 34, 64)], fill=(15, 15, 15))
    im.save(os.path.join(OUT, 'sign_chevron.png'))


def gen_ui():
    """Small UI glyphs (white on transparent), original drawings."""
    print('ui icons')
    d = os.path.join(OUT, 'ui')
    os.makedirs(d, exist_ok=True)
    S = 128
    def canvas():
        im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        return im, ImageDraw.Draw(im)
    W = (255, 255, 255, 255)
    # steering wheel
    im, dr = canvas()
    dr.ellipse([14, 14, 114, 114], outline=W, width=10)
    dr.ellipse([48, 48, 80, 80], fill=W)
    dr.line([20, 64, 48, 60], fill=W, width=9); dr.line([108, 64, 80, 60], fill=W, width=9); dr.line([64, 78, 64, 110], fill=W, width=9)
    im.save(os.path.join(d, 'steer.png'))
    # cabin (wheel in a frame)
    im, dr = canvas()
    dr.rounded_rectangle([8, 20, 120, 110], radius=12, outline=W, width=7)
    dr.ellipse([40, 46, 88, 94], outline=W, width=6); dr.ellipse([58, 62, 70, 74], fill=W); dr.line([64, 74, 64, 94], fill=W, width=5)
    im.save(os.path.join(d, 'cabin.png'))
    # road / exterior
    im, dr = canvas()
    dr.polygon([(40, 118), (56, 12), (72, 12), (88, 118)], outline=W, width=6)
    dr.line([64, 104, 64, 86], fill=W, width=5); dr.line([64, 72, 64, 54], fill=W, width=5); dr.line([64, 40, 64, 26], fill=W, width=5)
    im.save(os.path.join(d, 'road.png'))
    # camera
    im, dr = canvas()
    dr.rounded_rectangle([10, 36, 118, 104], radius=12, outline=W, width=8)
    dr.polygon([(40, 36), (50, 20), (78, 20), (88, 36)], outline=W, width=6)
    dr.ellipse([44, 50, 84, 90], outline=W, width=7)
    im.save(os.path.join(d, 'camera.png'))
    # garage (house with roller door)
    im, dr = canvas()
    dr.polygon([(10, 54), (64, 14), (118, 54)], outline=W, width=8)
    dr.rectangle([22, 54, 106, 114], outline=W, width=8)
    for y in (72, 88, 104):
        dr.line([28, y, 100, y], fill=W, width=5)
    im.save(os.path.join(d, 'garage.png'))
    # map / route pin
    im, dr = canvas()
    dr.polygon([(8, 30), (46, 14), (82, 30), (120, 14), (120, 100), (82, 114), (46, 100), (8, 114)], outline=W, width=7)
    dr.line([46, 14, 46, 100], fill=W, width=5); dr.line([82, 30, 82, 114], fill=W, width=5)
    im.save(os.path.join(d, 'map.png'))
    # sun
    im, dr = canvas()
    dr.ellipse([40, 40, 88, 88], outline=W, width=7)
    for k in range(8):
        a = k * math.pi / 4
        dr.line([64 + math.cos(a) * 36, 64 + math.sin(a) * 36, 64 + math.cos(a) * 52, 64 + math.sin(a) * 52], fill=W, width=7)
    im.save(os.path.join(d, 'sun.png'))
    # rain cloud
    im, dr = canvas()
    dr.ellipse([20, 20, 70, 70], fill=W); dr.ellipse([50, 12, 108, 70], fill=W); dr.rectangle([24, 44, 104, 72], fill=W)
    for x in (36, 64, 92):
        dr.line([x + 6, 84, x - 4, 114], fill=W, width=8)
    im.save(os.path.join(d, 'rain.png'))
    # snow
    im, dr = canvas()
    for k in range(6):
        a = k * math.pi / 3
        dr.line([64 - math.cos(a) * 50, 64 - math.sin(a) * 50, 64 + math.cos(a) * 50, 64 + math.sin(a) * 50], fill=W, width=8)
    im.save(os.path.join(d, 'snow.png'))
    # fog
    im, dr = canvas()
    for y, w in ((34, 90), (58, 110), (82, 80), (104, 100)):
        dr.line([14 + (110 - w) // 2, y, 14 + (110 - w) // 2 + w, y], fill=W, width=9)
    im.save(os.path.join(d, 'fog.png'))
    # storm
    im, dr = canvas()
    dr.ellipse([20, 12, 70, 60], fill=W); dr.ellipse([50, 6, 108, 60], fill=W); dr.rectangle([24, 34, 104, 62], fill=W)
    dr.polygon([(70, 62), (48, 98), (64, 98), (52, 126), (88, 86), (70, 86), (86, 62)], fill=W)
    im.save(os.path.join(d, 'storm.png'))
    # moon (night)
    im, dr = canvas()
    dr.ellipse([20, 16, 110, 112], fill=W)
    dr.ellipse([56, 4, 140, 92], fill=(0, 0, 0, 0))
    im.save(os.path.join(d, 'moon.png'))
    # sunrise
    im, dr = canvas()
    dr.ellipse([34, 44, 94, 104], outline=W, width=8)
    dr.rectangle([0, 78, 128, 128], fill=(0, 0, 0, 0))
    dr.line([8, 80, 120, 80], fill=W, width=8)
    for k in range(5):
        a = math.pi + k * math.pi / 4
        dr.line([64 + math.cos(a) * 44, 80 + math.sin(a) * 44, 64 + math.cos(a) * 58, 80 + math.sin(a) * 58], fill=W, width=7)
    dr.line([24, 100, 104, 100], fill=W, width=6); dr.line([40, 116, 88, 116], fill=W, width=6)
    im.save(os.path.join(d, 'sunrise.png'))
    # cloud
    im, dr = canvas()
    dr.ellipse([14, 28, 74, 92], fill=W); dr.ellipse([46, 18, 114, 92], fill=W); dr.rectangle([20, 54, 108, 94], fill=W)
    im.save(os.path.join(d, 'cloud.png'))
    # overcast
    im, dr = canvas()
    dr.ellipse([10, 20, 64, 76], fill=W); dr.ellipse([40, 12, 104, 78], fill=W); dr.rectangle([14, 46, 100, 80], fill=W)
    dr.ellipse([50, 50, 120, 108], fill=(255, 255, 255, 190)); dr.rectangle([54, 74, 116, 110], fill=(255, 255, 255, 190))
    im.save(os.path.join(d, 'overcast.png'))
    # arrow blinker left/right, wipers, lights, horn, pause, play, wrench, trailer, truck, menu
    def arrow(name, flip):
        im, dr = canvas()
        pts = [(84, 20), (84, 108), (24, 64)] if not flip else [(44, 20), (44, 108), (104, 64)]
        dr.polygon(pts, fill=W)
        im.save(os.path.join(d, name))
    arrow('arrow_l.png', False); arrow('arrow_r.png', True)
    im, dr = canvas()
    dr.arc([10, 30, 118, 150], 180, 360, fill=W, width=8)
    dr.line([64, 104, 104, 30], fill=W, width=9)
    dr.line([104, 30, 30, 14], fill=W, width=7)
    im.save(os.path.join(d, 'wiper.png'))
    im, dr = canvas()
    dr.pieslice([10, 28, 70, 100], 90, 270, fill=W)
    for y in (40, 64, 88):
        dr.line([80, y, 118, y], fill=W, width=7)
    im.save(os.path.join(d, 'lights.png'))
    im, dr = canvas()
    dr.polygon([(16, 50), (50, 50), (96, 20), (96, 108), (50, 78), (16, 78)], fill=W)
    dr.arc([86, 36, 124, 92], 290, 70, fill=W, width=7)
    im.save(os.path.join(d, 'horn.png'))
    im, dr = canvas(); dr.rectangle([30, 22, 52, 106], fill=W); dr.rectangle([76, 22, 98, 106], fill=W); im.save(os.path.join(d, 'pause.png'))
    im, dr = canvas(); dr.polygon([(34, 16), (112, 64), (34, 112)], fill=W); im.save(os.path.join(d, 'play.png'))
    im, dr = canvas()
    dr.ellipse([26, 26, 102, 102], outline=W, width=16); dr.ellipse([50, 50, 78, 78], fill=W)
    for k in range(8):
        a = k * math.pi / 4
        dr.line([64 + math.cos(a) * 44, 64 + math.sin(a) * 44, 64 + math.cos(a) * 58, 64 + math.sin(a) * 58], fill=W, width=14)
    im.save(os.path.join(d, 'gear.png'))
    im, dr = canvas()
    dr.rounded_rectangle([6, 34, 84, 92], radius=6, outline=W, width=7)
    dr.polygon([(90, 46), (118, 46), (122, 92), (90, 92)], outline=W, width=6)
    for x in (30, 62, 106):
        dr.ellipse([x - 9, 90, x + 9, 112], fill=W)
    im.save(os.path.join(d, 'truck.png'))
    im, dr = canvas()
    dr.rounded_rectangle([14, 20, 114, 96], radius=10, outline=W, width=7)
    dr.ellipse([40, 40, 88, 88], outline=W, width=6)
    dr.line([52, 106, 44, 122], fill=W, width=7); dr.line([76, 106, 84, 122], fill=W, width=7)
    im.save(os.path.join(d, 'wheelview.png'))
    im, dr = canvas()
    dr.rounded_rectangle([40, 8, 88, 120], radius=10, outline=W, width=7)
    dr.line([50, 26, 78, 26], fill=W, width=5); dr.ellipse([56, 98, 72, 114], outline=W, width=4)
    im.save(os.path.join(d, 'phone.png'))
    im, dr = canvas()
    dr.ellipse([30, 30, 98, 98], outline=W, width=9); dr.line([64, 64, 64, 38], fill=W, width=7); dr.line([64, 64, 86, 76], fill=W, width=7)
    im.save(os.path.join(d, 'time.png'))
    im, dr = canvas()
    dr.polygon([(24, 104), (104, 104), (64, 16)], outline=W, width=8)
    dr.line([64, 44, 64, 76], fill=W, width=8); dr.ellipse([59, 86, 69, 96], fill=W)
    im.save(os.path.join(d, 'warn.png'))
    im, dr = canvas()
    dr.line([26, 36, 102, 36], fill=W, width=10); dr.line([26, 64, 102, 64], fill=W, width=10); dr.line([26, 92, 102, 92], fill=W, width=10)
    im.save(os.path.join(d, 'menu.png'))
    im, dr = canvas()
    dr.rectangle([18, 30, 110, 98], outline=W, width=8); dr.polygon([(18, 30), (64, 66), (110, 30)], outline=W, width=6)
    im.save(os.path.join(d, 'job.png'))
    im, dr = canvas()
    dr.rounded_rectangle([12, 26, 116, 102], radius=8, outline=W, width=8); dr.ellipse([46, 42, 82, 86], outline=W, width=7)
    im.save(os.path.join(d, 'photo.png'))
    im, dr = canvas()
    dr.polygon([(64, 10), (78, 50), (120, 50), (86, 76), (98, 118), (64, 92), (30, 118), (42, 76), (8, 50), (50, 50)], outline=W, width=6)
    im.save(os.path.join(d, 'star.png'))
    im, dr = canvas()
    dr.line([64, 112, 64, 20], fill=W, width=10); dr.polygon([(34, 48), (64, 10), (94, 48)], fill=W)
    im.save(os.path.join(d, 'up.png'))
    im, dr = canvas()
    dr.polygon([(34, 118), (50, 10), (78, 10), (94, 118), (78, 118), (64, 50), (50, 118)], fill=W)
    im.save(os.path.join(d, 'pedal.png'))
    im, dr = canvas()
    dr.ellipse([12, 12, 116, 116], outline=W, width=9); dr.line([64, 64, 96, 36], fill=W, width=8); dr.ellipse([56, 56, 72, 72], fill=W)
    im.save(os.path.join(d, 'speed.png'))
    im, dr = canvas()
    dr.line([16, 108, 112, 108], fill=W, width=10); dr.polygon([(30, 96), (30, 60), (70, 60), (70, 30), (96, 30), (96, 96)], outline=W, width=8)
    im.save(os.path.join(d, 'crash.png'))
    im, dr = canvas()
    for k in range(3):
        dr.polygon([(16 + k * 34, 112), (34 + k * 34, 112), (52 + k * 34, 16), (34 + k * 34, 16)], fill=W)
    im.save(os.path.join(d, 'fast.png'))
    im, dr = canvas()
    dr.polygon([(30, 16), (30, 112), (104, 64)], fill=W); dr.line([110, 24, 110, 104], fill=W, width=9)
    im.save(os.path.join(d, 'skip.png'))
    im, dr = canvas()
    dr.arc([22, 22, 106, 106], 300, 240, fill=W, width=10); dr.polygon([(8, 40), (52, 30), (40, 76)], fill=W)
    im.save(os.path.join(d, 'reset.png'))
    im, dr = canvas()
    dr.rounded_rectangle([10, 36, 118, 92], radius=28, outline=W, width=8); dr.ellipse([22, 44, 74, 84], fill=W)
    im.save(os.path.join(d, 'toggle.png'))
    im, dr = canvas()
    dr.ellipse([16, 16, 112, 112], outline=W, width=8); dr.arc([34, 34, 94, 94], 200, 340, fill=W, width=7); dr.ellipse([56, 56, 72, 72], fill=W)
    im.save(os.path.join(d, 'info.png'))
    # app icon (original): stylised truck silhouette on blue gradient
    im = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for y in range(512):
        t = y / 511
        c = (int(18 + 10 * t), int(44 + 50 * t), int(96 + 80 * t), 255)
        dr.line([0, y, 511, y], fill=c)
    # road
    dr.polygon([(0, 512), (190, 300), (322, 300), (512, 512)], fill=(40, 42, 48, 255))
    for k in range(6):
        y0 = 330 + k * k * 6 + k * 8
        w = 4 + k * 3
        dr.rectangle([256 - w, y0, 256 + w, y0 + 6 + k * 3], fill=(250, 200, 60, 255))
    # truck
    dr.rounded_rectangle([96, 150, 300, 320], radius=26, fill=(232, 238, 248, 255))
    dr.rounded_rectangle([318, 176, 424, 320], radius=22, fill=(242, 150, 40, 255))
    dr.rounded_rectangle([334, 190, 410, 246], radius=10, fill=(30, 50, 80, 255))
    dr.ellipse([120, 300, 176, 356], fill=(20, 20, 22, 255)); dr.ellipse([350, 300, 406, 356], fill=(20, 20, 22, 255))
    dr.rectangle([326, 270, 346, 288], fill=(255, 240, 180, 255)); dr.rectangle([396, 270, 416, 288], fill=(255, 240, 180, 255))
    im.save(os.path.join(d, 'icon.png'))
    print('  wrote ui icons')


def main():
    what = sys.argv[1:] or ['all']
    steps = {
        'asphalt': gen_asphalt, 'paint': gen_asphalt_extra, 'grass': gen_grass, 'gravel': gen_gravel, 'dirt': gen_dirt,
        'rock': gen_rock, 'snow': gen_snow, 'brick': gen_brick, 'plaster': gen_plaster, 'roof': gen_roof, 'concrete': gen_concrete,
        'metal': gen_metal, 'wood': gen_wood, 'cobble': gen_cobble, 'windows': gen_window_atlas, 'facades': gen_facade_sheets,
        'tree': gen_tree, 'grasscard': gen_grass_card, 'weather': gen_weather_sprites, 'misc': gen_misc, 'signs': gen_signs, 'ui': gen_ui,
    }
    for k, fn in steps.items():
        if 'all' in what or k in what:
            fn()
    print('done ->', OUT)


if __name__ == '__main__':
    main()
