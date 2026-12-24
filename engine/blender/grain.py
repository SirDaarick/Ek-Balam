"""Cleans a baked light map: fills thin dark lines, mends the edge of each piece and smooths the grain that shows as blotches on ceilings. Only needs numpy.

`light.save` runs it on every bake. On a map that is already baked:
python grain.py luz.webp luz.webp     (needs Pillow)
"""
import numpy as np


def rolled(x, dy, dx):
    """`x` moved by (dy, dx) texels; the border repeats."""
    return np.take(np.take(x, np.clip(np.arange(x.shape[0]) + dy, 0, x.shape[0] - 1), 0), np.clip(np.arange(x.shape[1]) + dx, 0, x.shape[1] - 1), 1)


def extreme(x, reach, pick):
    for axis in (0, 1):
        x = pick.reduce([rolled(x, *((k, 0) if axis == 0 else (0, k))) for k in range(-reach, reach + 1)])
    return x


def spread(image, reach=2):
    """Each piece's light grows over the black around it: a texel half on the black shows as a dashed line along the joint of two pieces."""
    grey = image.mean(2)
    lit = extreme(grey, 1, np.minimum) > .03      # neither black nor next to it
    total, weight = np.zeros_like(image), np.zeros_like(grey)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            w = rolled(lit, dy, dx) / (1 + 4 * (dy * dy + dx * dx))
            total += rolled(image, dy, dx) * w[..., None]
            weight += w
    return np.where((~lit & (weight > 0))[..., None], total / np.maximum(weight, 1e-6)[..., None], image)


def clean(image, line=2, reach=4, contrast=.035):
    """`image`: (height, width, 3) in 0..1 as stored (sRGB). Dark lines up to 2 * `line` texels wide are where another piece crosses the
    surface: they take the light around them. Then each texel averages its neighbours of similar light, so shadows keep their edges."""
    image = image.astype(np.float32)
    grey = image.mean(2)
    closed = extreme(extreme(grey, line, np.maximum), line, np.minimum)
    hole = (grey < .85 * closed) & (closed > .12)
    total, weight = np.zeros_like(image), np.zeros_like(grey)
    for dy in range(-line - 1, line + 2):
        for dx in range(-line - 1, line + 2):
            w = np.where(rolled(hole, dy, dx) | (rolled(grey, dy, dx) < .85 * closed), 0, 1).astype(np.float32)
            total += rolled(image, dy, dx) * w[..., None]
            weight += w
    image = np.where((hole & (weight > 0))[..., None], total / np.maximum(weight, 1)[..., None], image)
    # The grain hides behind a small average, which says who is similar better than one noisy texel does.
    guide = sum(rolled(image.mean(2), dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
    total, weight = np.zeros_like(image), np.zeros_like(grey)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            if dy * dy + dx * dx > reach * reach: continue
            w = np.exp(-((rolled(guide, dy, dx) - guide) / contrast) ** 2)
            total += rolled(image, dy, dx) * w[..., None]
            weight += w
    return spread(total / weight[..., None])


if __name__ == "__main__":
    # A flat piece on black: its half-lit edge mends, the far black stays, and a real shadow keeps its place.
    test = np.zeros((24, 40, 3), np.float32); test[4:20, 4:36] = .6; test[4:20, 4] = .3; test[4:20, 20:36] = .4
    done = clean(test)
    assert abs(done[12, 4, 0] - .6) < .03 and done[12, 0, 0] < .01 and abs(done[12, 17, 0] - .6) < .03 and abs(done[12, 23, 0] - .4) < .03
    import sys
    from PIL import Image
    source, target = sys.argv[1:]
    out = clean(np.asarray(Image.open(source).convert("RGB")) / 255)
    Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)).save(target, quality=88, method=6)
