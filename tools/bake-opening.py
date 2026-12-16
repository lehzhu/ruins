# /// script
# dependencies = ["numpy", "opencv-python-headless"]
# ///
"""uv run tools/bake-opening.py trailer/PATH-2067-share.mp4 (requires ffmpeg)."""
import subprocess
import sys
from pathlib import Path

import cv2 as cv
import numpy as np

W, H = 1440, 672
FPS = 30
output = Path(__file__).resolve().parents[1] / "assets/story/opening.mp4"


def blackout():
    """Lake Ontario, looking north. Cut the grid district by district."""
    rng = np.random.default_rng(2067)
    y, x = np.mgrid[:H, :W].astype("f")
    smoke = sum(cv.resize(rng.standard_normal((n, n), dtype="f"), (W, H),
                          interpolation=cv.INTER_CUBIC) / n**.45 for n in (5, 12, 28, 65, 150, 350))
    glow = np.exp(-((x-760)/640)**2 - ((y-422)/300)**2)
    sky = (1 + smoke*.48) * glow
    city = np.stack([13+sky*32, 8+sky*54, 8+sky*148], axis=2)
    lights = np.zeros_like(city)
    grid = np.zeros((H, W), dtype="f")
    shore = 528
    rand = rng.integers
    for depth in range(4):
        left = -20
        while left < W:
            w = rand(16, 44) + 7*depth
            height = rand(50, 185) * (1 + depth*.17)
            if depth == 2 and left > 640:
                height *= 1.4
            top = shore - int(height * (.51 + .63*np.sin(np.pi*left/W))) + (143 if depth == 3 else 0)
            top = min(top, shore-18)
            shade = (3-depth)*rng.uniform(3, 8)
            color = (8+shade*.6, 5+shade*.63, 5+shade*1.54)
            cutoff = .22+.045*(left//160) + .1*rng.random()
            roof = top-rand(2, 8)
            for layer, ink in ((city, color), (lights, (0, 0, 0)), (grid, cutoff)):
                cv.rectangle(layer, (left, top), (left+w, shore), ink, -1)
                cv.rectangle(layer, (left+w//4, roof), (left+w*3//4, top), ink, -1)
            cv.line(city, (left+2, top), (left+2, shore), (17, 14, 19+shade*2), 2)
            cv.line(city, (left+w-1, top), (left+w-1, shore), (10, 7, 9), 3)
            pitch = 4+depth
            for row in range(top+4, shore, pitch):
                intensity = rng.choice([.07, .15, .4, .85])
                for col in range(max(0, left+5), left+w-3, pitch):
                    if rng.random() < .56:
                        tint = (163, 220, 255) if rng.random() < .72 else (240, 178, 130)
                        lights[row:row+depth+1, col:col+pitch-2] = np.array(tint)*intensity
            if rand(4) == 0:
                cv.line(city, (left+7, top-16), (left+7, top), color)
                cv.circle(lights, (left+7, top-16), 1, (30, 40, 255), -1)
                cv.circle(grid, (left+7, top-16), 3, cutoff, -1)
            left += w + rand(-7, 6)

    cx = 557
    for layer, ink in ((city, (12, 8, 10)), (lights, (0, 0, 0))):
        cv.fillPoly(layer, [np.array([(cx-18, shore), (cx-5, 196), (cx-2, 89),
                                      (cx+2, 89), (cx+5, 196), (cx+18, shore)])], ink)
        cv.line(layer, (cx, 46), (cx, 92), ink, 2)
        for h, radius in [(144, 8), (212, 34), (221, 28), (228, 20)]:
            cv.ellipse(layer, (cx, h), (radius, 7), 0, 0, 360, ink, -1)
    for h, radius in [(144, 8), (210, 34), (218, 29), (225, 22)]:
        cv.line(lights, (cx-radius, h), (cx+radius, h), (40, 62, 255), 2)
    cv.line(lights, (cx-3, 231), (cx-14, shore), (17, 25, 114), 3)
    for h in (46, 84, 123, 183):
        cv.circle(lights, (cx, h), 2, (102, 123, 255), -1)
    city += (np.exp(-((y-470)/55)**2)*glow*(1+smoke*.6))[:, :, None]*[12, 17, 42]
    vignette = np.clip(1.1 - ((x-W/2)/900)**2 - ((y-H/2)/510)**2, .12, 1)
    grid[(abs(x-cx) < 38) & ((y < 238) | (abs(x-cx) < 18))] = .76
    ripple = rng.normal(size=(H-shore, W)).astype("f")
    for i in range(150):
        t = i/150
        lit = lights * (grid > t)[:, :, None]
        frame = city + lit + cv.GaussianBlur(lit, (0, 0), 2)*.66 + cv.GaussianBlur(lit, (0, 0), 9)
        wave = np.roll(ripple, i//3, axis=0)
        water = cv.remap(frame, x[shore:]+wave*6, 2*shore-y[shore:]+wave*14,
                         cv.INTER_LINEAR, borderMode=cv.BORDER_REFLECT)
        frame[shore:] = cv.blur(water, (9, 1))*.53 + 2
        frame *= (vignette * min(1, t*8, (1-t)*8))[:, :, None]
        zoom = 1+.045*t
        yield cv.warpAffine(np.clip(frame, 0, 255).astype("uint8"),
                            cv.getRotationMatrix2D((W/2, H/2), 0, zoom), (W, H))


# (source frame, frame count, top crop). Keep the signboards, remove the
# trailer's burned-in subtitles, round counter and promotional end copy.
cuts = [(0, 138, 92), (138, 150, None), (288, 150, 0), (438, 162, 0),
        (600, 180, 0), (780, 75, 92), (892, 128, 0), (1140, 180, 0),
        (1320, 66, 0), (1560, 135, 0)]


def pictures(source):
    video = cv.VideoCapture(source)
    for start, length, crop in cuts:
        if crop is None:
            yield from blackout()
            continue
        video.set(cv.CAP_PROP_POS_FRAMES, start)
        for i in range(length):
            ok, frame = video.read()
            if not ok:
                raise ValueError(f"Missing frame {start+i}")
            if start == 288 and not i:
                label = frame[36:108, 1630:1870].copy()
            if start == 1140:
                frame[36:108, 1630:1870] = label
            if start == 1560:
                # Hold the clean skyline before the trailer's sales pitch.
                if i == 18:
                    title = frame.copy()
                if i > 18:
                    frame = title
                frame = cv.convertScaleAbs(frame, alpha=min(1, (length-i)/22))
            yield cv.resize(frame[crop:crop+896], (W, H), interpolation=cv.INTER_AREA)


def bake(source):
    audio = []
    # Keep the score continuous across adjacent shots.
    segments = []
    for start, length, _ in cuts:
        if segments and sum(segments[-1]) == start:
            segments[-1][1] += length
        else:
            segments.append([start, length])
    for i, (start, length) in enumerate(segments):
        fade = .65 if i == len(segments)-1 else .014
        audio.append(f"[1:a]atrim={start/FPS}:{(start+length)/FPS},asetpts=PTS-STARTPTS,"
                     f"afade=in:st=0:d=0.012,afade=out:st={length/FPS-fade}:d={fade}[a{i}]")
    tracks = "".join(f"[a{i}]" for i in range(len(segments)))
    audio.append(f"{tracks}concat=n={len(segments)}:v=0:a=1,volume=-9dB[out]")
    cmd = ["ffmpeg", "-v", "error", "-n", "-f", "rawvideo", "-pix_fmt", "bgr24",
           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", source,
           "-filter_complex", ";".join(audio), "-map", "0:v", "-map", "[out]",
           "-vf", "scale=1200:560,hqdn3d=1.5:1.5:3:3",
           "-c:a", "aac", "-b:a", "112k", "-c:v", "libx264", "-crf", "22", "-preset", "slow",
           "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output)]
    stills = []
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        for i, frame in enumerate(pictures(source)):
            # One strip for the reduced-motion and unavailable-video path.
            if i in (90, 212, 340, 510, 638, 736, 816, 954, 1070, 1191, 1270):
                stills.append(cv.resize(frame, (900, 420), interpolation=cv.INTER_AREA))
            encoder.stdin.write(frame.tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("Encoding failed")
    cv.imwrite(str(output.with_suffix(".webp")), np.vstack(stills), [cv.IMWRITE_WEBP_QUALITY, 86])


if __name__ == "__main__":
    bake(sys.argv[1])
