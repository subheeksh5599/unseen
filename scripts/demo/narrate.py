#!/usr/bin/env python3
"""Mix the user's narration clips over the Unseen demo recording.

A: picture untouched (stream copy) + voice.
B: three MetaMask warning spans removed (re-encode) + voice re-timed to the cut.
Gate: every line must start >= 0.8 s after the previous one ends and end before the video ends.
"""
import subprocess, sys, os

SRC = os.path.expanduser("~/Downloads/export-1796833763207.mp4")
D = os.path.expanduser("~/Downloads/")
OUT = os.path.expanduser("~/Movies/")
V = {
    "L1": "pocket-tts-every-payment-you-get-on-a-pub.wav",
    "L2": "pocket-tts-im-paying-an-ai-agent-on-qdays.wav",
    "L3": "pocket-tts-i-see-exactly-who-im-paying-it.wav",
    "L4": "pocket-tts-heres-the-difference-i-saw-uns.wav",
    "L5": "pocket-tts-now-im-the-agent-one-signature.wav",
    "L6": "pocket-tts-my-browser-checked-every-annou.wav",
    "L9": "pocket-tts-a-fresh-destination-is-fine-on.wav",
    "L10": "pocket-tts-at-tax-time-i-hand-my-accounta(1).wav",
    "L11": "pocket-tts-the-accountant-drops-the-file-.wav",
    "L12": "pocket-tts-payments-hidden-from-the-chain.wav",
}
# start times (s) on each timeline
PLAN_A = {"L1": 0.3, "L2": 26.0, "L3": 33.4, "L4": 43.6, "L5": 62.3, "L6": 74.0, "L9": 108.0, "L10": 140.0, "L11": 161.5, "L12": 170.6}
PLAN_B = {"L1": 0.3, "L2": 21.7, "L3": 29.1, "L4": 39.3, "L5": 52.5, "L6": 60.7, "L9": 95.7, "L10": 127.7, "L11": 149.2, "L12": 158.3}
CUTS = [(15.4, 19.7), (38.4, 41.9), (64.4, 68.9)]  # removed in B


def dur(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).decode())


def gate(plan, total):
    prev_end, prev = -1.0, None
    for k, s in sorted(plan.items(), key=lambda kv: kv[1]):
        e = s + dur(D + V[k])
        if prev is not None and s - prev_end < 0.8:
            sys.exit(f"GATE: {k} starts {s - prev_end:.2f}s after {prev} ends")
        if e > total:
            sys.exit(f"GATE: {k} ends at {e:.2f} past the video end {total:.2f}")
        print(f"  {k:4} {s:7.2f} -> {e:7.2f}")
        prev_end, prev = e, k


def audio_graph(plan, first_input):
    parts, labels = [], []
    for i, (k, s) in enumerate(plan.items()):
        idx = first_input + i
        ms = int(round(s * 1000))
        parts.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]")
        labels.append(f"[a{i}]")
    parts.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=longest,"
                 "highpass=f=70,alimiter=limit=0.85,loudnorm=I=-16:TP=-1.5,volume=-1.5dB,"
                 "apad[aout]")
    return ";".join(parts)


def run(cmd):
    print(" ".join(cmd[:6]), "...")
    subprocess.run(cmd, check=True)


total = dur(SRC)
which = sys.argv[1:] or ["A", "B"]

if "A" in which:
    print("A gate"); gate(PLAN_A, total)
    ins = ["-i", SRC]
    for k in PLAN_A: ins += ["-i", D + V[k]]
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *ins,
         "-filter_complex", audio_graph(PLAN_A, 1),
         "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
         "-t", f"{total:.3f}", "-movflags", "+faststart", OUT + "unseen-demo-narrated.mp4"])

if "B" in which:
    keep, t = [], 0.0
    for a, b in CUTS:
        keep.append((t, a)); t = b
    keep.append((t, total))
    btotal = sum(b - a for a, b in keep)
    print(f"B gate (duration {btotal:.2f})"); gate(PLAN_B, btotal)
    vparts = [f"[0:v]trim=start={a}:end={b},setpts=PTS-STARTPTS[v{i}]" for i, (a, b) in enumerate(keep)]
    vparts.append("".join(f"[v{i}]" for i in range(len(keep))) + f"concat=n={len(keep)}:v=1:a=0,fps=60,format=yuv420p[vout]")
    ins = ["-i", SRC]
    for k in PLAN_B: ins += ["-i", D + V[k]]
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *ins,
         "-filter_complex", ";".join(vparts) + ";" + audio_graph(PLAN_B, 1),
         "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
         "-c:a", "aac", "-b:a", "192k", "-t", f"{btotal:.3f}", "-movflags", "+faststart",
         OUT + "unseen-demo-narrated-clean.mp4"])
print("done")
