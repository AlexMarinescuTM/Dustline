"""Render Dustline's original menu score. Requires numpy, scipy and ffmpeg.
Run python tools/sounds/build-menu.py from the repository root.
No external recordings or samples. The deterministic score and instruments live here.
"""
from pathlib import Path
import tempfile
import subprocess
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io.wavfile import write

RATE = 48000
BPM = 132
BEAT = 60 / BPM
BARS = 64
DURATION = BARS * 4 * BEAT
N = round(DURATION * RATE)
rng = np.random.default_rng(81471)
dry = np.zeros((N, 2), dtype=np.float64)
space = np.zeros_like(dry)

def filt(x, hz, kind="lowpass"):
    return sosfilt(butter(2, hz, btype=kind, fs=RATE, output="sos"), x)

def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE

def hz(note):
    return 440 * 2 ** ((note - 69) / 12)

def envelope(t, attack, release):
    return (1 - np.exp(-t / attack)) * np.minimum(1, (t[-1] - t) / release)

def place(x, beat, level, pan=0, wet=.14):
    start = round(beat * BEAT * RATE)
    stereo = x[:, None] * np.array([np.sqrt((1-pan)/2), np.sqrt((1+pan)/2)]) * level
    # Wrap every instrument and its tail into the loop.
    for offset in range(0, len(x), N):
        part = stereo[offset:offset+N]
        indices = (start + np.arange(offset, offset+len(part))) % N
        dry[indices] += part
        space[indices] += part * wet

def drum(low=False):
    t = time(.8 if low else .45)
    f = (53 if low else 112) + (85 if low else 125) * np.exp(-t/.014)
    phase = np.cumsum(f) * 2*np.pi/RATE
    body = np.sin(phase) * np.exp(-t/(.21 if low else .12))
    skin = filt(rng.normal(0,1,len(t)), 1500) * np.exp(-t/.012) * .35
    x = np.tanh((body+skin)*1.5) * np.minimum(1,t/.0015)
    x *= np.minimum(1,(t[-1]-t)/.02)
    return x

def snare():
    t = time(.29)
    air = filt(filt(rng.normal(0,1,len(t)),700,"highpass"),7200)
    snap = air * (.65*np.exp(-t/.052)+.45*np.exp(-t/.007))
    shell = (np.sin(2*np.pi*182*t)+.3*np.sin(2*np.pi*347*t))*np.exp(-t/.038)*.35
    return (snap+shell)*np.minimum(1,t/.0007)*np.minimum(1,(t[-1]-t)/.02)

def hat():
    t = time(.085)
    return filt(rng.normal(0,1,len(t)),5400,"highpass")*np.exp(-t/.017)*np.minimum(1,t/.0005)

def bass(note):
    t = time(BEAT*.47)
    f = hz(note)
    phase = 2*np.pi*f*t
    x = np.sin(phase)+.25*np.sin(phase*2)+.13*np.sin(phase*3)
    return np.tanh(x*1.35)*np.exp(-t/1.1)*envelope(t,.006,.035)

def string(note, duration, attack=.018):
    t = time(duration)
    f = hz(note)
    x = np.zeros(len(t))
    # Bowed harmonics, gentle detuning and vibrato.
    for detune in [-.0023,.0018]:
        phase = 2*np.pi*f*(1+detune)*t + .035*np.sin(2*np.pi*5.2*t)
        for k in range(1,11):
            x += np.sin(phase*k + .2*k) / k**1.65
    breath = filt(rng.normal(0,1,len(t)),2400)*.05
    return (x*.35+breath)*envelope(t,attack,.13)

def bell(note):
    t = time(2.6)
    f=hz(note)
    x=(np.sin(2*np.pi*f*t + 1.4*np.sin(2*np.pi*f*2*t)*np.exp(-t/.08))+
       .14*np.sin(2*np.pi*f*3.01*t)*np.exp(-t/.11))
    return x*np.exp(-t/.62)*envelope(t,.003,.1)

def swell(note):
    t=time(BEAT*3.7)
    phase=2*np.pi*hz(note)*t
    x=sum(np.sin(phase*k)/k**1.3 for k in range(1,7))
    return x*np.sin(np.pi*t/(t[-1]+1/RATE))**1.6*.4

kick=drum(True)
tom=drum()
sn=snare()
hh=hat()
# E minor -> C -> A minor -> B, resolving into E at the loop.
roots=[28,28,24,24,33,33,35,35]
for bar in range(BARS):
    section=bar//8
    root=roots[bar%8]
    beat=bar*4
    # A quiet opening, rising intensity, an eight-bar break and a return.
    strength=[.62,.82,1,.9,.42,.88,1,.72][section]
    beat_drums=section!=4
    chord=[root+24,root+31,root+(28 if bar%8 in [2,3,6,7] else 27)]
    for j,note in enumerate(chord):
        place(string(note,4*BEAT+.65,.32),beat,.075 if section!=4 else .11,(j-1)*.65,.7)
    if beat_drums:
        for step in [0,1.5,2,3.5] if section in [2,5,6] else [0,2]:
            place(kick,beat+step,.34*strength,0,.12)
        for step in [1,3]:
            place(sn,beat+step,.22*strength,-.08,.32)
            # Quiet grace notes give the snare a military cadence.
            if bar%2==1:
                place(sn,beat+step-.11,.048*strength,.12,.22)
                place(sn,beat+step-.21,.032*strength,-.15,.22)
        for i in range(8):
            place(hh,beat+i*.5,.035*strength*(1 if i%2==0 else .6),(-1)**i*.4,.12)
    elif bar%2==0:
        place(kick,beat,.15,0,.45)
    if section!=4:
        notes=[root,root,root+12,root,root+7,root,root+12,root+7]
        for i,note in enumerate(notes):
            place(bass(note),beat+i*.5,.14*strength,0,.045)
            if section in [1,2,3,5,6]:
                place(string(note+24,BEAT*.44),beat+i*.5,.043*strength,(-1)**i*.42,.4)
    if bar%4==0:
        place(swell(root+12),beat,.15*strength,-.15,.6)
        place(swell(root+19),beat,.07*strength,.2,.6)
    if section in [1,3,4,6,7]:
        # A sparse, original motif leaves space for interaction sounds.
        motif=[76,74,71,67,69,71,75,71]
        place(bell(motif[bar%8]),beat+(0 if bar%2==0 else 1.5),.09 if section==4 else .065,.35,.8)
    if bar%4==3 and section!=4:
        for j in range(4 if bar%8==7 else 2):
            place(tom,beat+3+j*.25,.10*strength*(1+j*.12),-.35+j*.21,.4)
    if bar%8==7:
        t=time(BEAT*1.6)
        rise=filt(filt(rng.normal(0,1,len(t)),1200,"highpass"),6000)*np.linspace(0,1,len(t))**2
        rise*=np.minimum(1,(t[-1]-t)/.018)
        place(rise,beat+2.4,.035,0,.65)

# Diffuse stereo reflections wrap across the boundary, preserving a continuous loop.
for j,(delay,gain) in enumerate([(0.067,.36),(.113,.28),(.191,.25),(.293,.20),(.431,.16),(.617,.13),(.887,.09),(1.173,.06)]):
    reflected=np.roll(space,round(delay*RATE),axis=0)
    if j%2: reflected=reflected[:,::-1]
    dry += reflected*gain
for ch in range(2):
    # Zero-phase filtering keeps the loop circular, including subsonic cleanup.
    spectrum=np.fft.rfft(dry[:,ch])
    frequencies=np.fft.rfftfreq(N,1/RATE)
    spectrum*=1/(1+(25/np.maximum(frequencies,.001))**4)
    spectrum*=1/(1+(frequencies/14500)**6)
    dry[:,ch]=np.fft.irfft(spectrum,n=N)
dry=np.tanh(dry*1.25)
dry*=.85/np.max(np.abs(dry))
out=Path("public/music")
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix="dustline-score-") as directory:
    wav=Path(directory)/"menu.wav"
    write(wav,RATE,(dry*32767).astype(np.int16))
    subprocess.run(["ffmpeg","-v","error","-y","-i",str(wav),"-c:a","libvorbis","-q:a","5",
                    "-metadata","title=Dustline - Mobilisation","-metadata","artist=Dustline",
                    str(out/"mobilisation.ogg")],check=True)
print(f"{DURATION:.3f}s | {BPM} BPM | peak {np.max(np.abs(dry)):.3f} | RMS {np.sqrt(np.mean(dry**2)):.3f}")
