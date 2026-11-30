# Builds the recorded engine loops for the Polo, Quantum taxi, Hilux and SAPS
# van in src/assets/audio/ (see src/game/engineSampled.js). Same method as
# scripts/build-engine-sound.py (the gusheshe's E30 loops), for 4-cylinders.
# Sources (Freesound HQ previews, put them in SRC first), all CC0 (public domain):
#   362942.mp3 = https://cdn.freesound.org/previews/362/362942_6598647-hq.mp3  "car, engine, start, Chevrolet Lacetti 1.4" by AlexanderChe (interior, idle)
#   362945.mp3 = https://cdn.freesound.org/previews/362/362945_6598647-hq.mp3  "car, driving, Chevrolet Lacetti 1.4" by AlexanderChe (interior, driving)
#   379914.mp3 = https://cdn.freesound.org/previews/379/379914_2309965-hq.mp3  "4WD Engine & Rev.wav" by Alex_hears_things (Toyota Hilux diesel)
# Each loop: track the firing tone, time-warp it to one steady pitch, cut a
# whole number of engine cycles (4 firings each) and crossfade the seam. Then
# encode each loop played twice (the game loops the middle stretch):
#   ffmpeg -stream_loop 1 -i petrol_idle.wav -c:a libopus -b:a 32k -ac 1 petrol_idle.ogg
#   ffmpeg -stream_loop 1 -i petrol_idle.wav -c:a aac -b:a 48k -ac 1 -ar 24000 petrol_idle.m4a
# Needs numpy + scipy + ffmpeg.
import numpy as np, json, sys, subprocess, os
from scipy.io import wavfile
from scipy.signal import medfilt, savgol_filter
SR=32000
SRC=os.environ.get('SRC','./engine-src/')
OUT=os.environ.get('OUT','./engine-build/')
def load(name):
    subprocess.run(['ffmpeg','-v','error','-y','-i',SRC+name,'-ac','1','-ar',str(SR),'/tmp/_l.wav'],check=True)
    sr,x=wavfile.read('/tmp/_l.wav'); return x.astype(np.float64)/32768
def track(x,a,b,guess,hop=0.005,win=0.09,lo=0.86,hi=1.16,fixed=False):
    n=int(win*SR); h=int(hop*SR); N=1<<16; fr=np.fft.rfftfreq(N,1/SR); hw=np.hanning(n)
    ts=[];Fs=[];F=guess
    i0=int(a*SR)-n//2; i1=int(b*SR)-n//2
    for i in range(i0,i1,h):
        S=np.abs(np.fft.rfft(x[i:i+n]*hw,N))
        c=guess if fixed else F; idx=np.where((fr>c*lo)&(fr<c*hi))[0]; j=idx[np.argmax(S[idx])]
        y0,y1,y2=np.log(S[j-1:j+2]+1e-12); d=0.5*(y0-y2)/(y0-2*y1+y2-1e-12)
        d=float(np.clip(np.nan_to_num(d),-0.5,0.5)); F=(j+d)*SR/N; ts.append((i+n/2)/SR); Fs.append(F)
    F=np.array(Fs); F=medfilt(F,9); F=savgol_filter(F,31,2)
    return np.array(ts),F
def flatten(x,a,b,guess,F0):
    t,F=track(x,a,b,guess,fixed=abs(guess-F0)<2,lo=0.9 if abs(guess-F0)<2 else 0.86,hi=1.1 if abs(guess-F0)<2 else 1.16)
    # phase-time mapping: u = integral(F/F0) dt
    dt=np.diff(t,prepend=t[0]); u=np.cumsum(F/F0*dt); u-=u[0]
    uk=np.arange(0,u[-1],1/SR)
    tk=np.interp(uk,u,t)
    y=np.interp(tk,np.arange(len(x))/SR,x)  # (linear interp; signal band << SR/2)
    return y,(F.min(),F.max())
def make_loop(y,F0,cycles,X=0.12,start=0.0):
    per=4.0/F0   # one 4-stroke cycle of a 4-cylinder = 4 firings
    L=int(round(cycles*per*SR)); Xn=int(X*SR); s=int(start*SR)
    seg=y[s:s+L+Xn]
    assert len(seg)==L+Xn, (len(seg),L+Xn,len(y))
    loop=seg[Xn:Xn+L].copy()
    w=np.linspace(0,1,Xn); fi=np.sin(w*np.pi/2); fo=np.cos(w*np.pi/2)
    loop[L-Xn:L]=seg[L:L+Xn]*fo+seg[0:Xn]*fi
    return loop
def hp(y,fc=25):
    # gentle DC/rumble high-pass (1-pole)
    a=np.exp(-2*np.pi*fc/SR); out=np.zeros_like(y); prev=0; px=0
    for i,v in enumerate(y): prev=a*(prev+v-px); px=v; out[i]=prev
    return out
def norm(y,rms_db):
    r=np.sqrt(np.mean(y**2)); return y*(10**(rms_db/20)/r)
lac_idle=load('362942.mp3'); lac_drive=load('362945.mp3'); hilux=load('379914.mp3')
specs={
 # name: (src, a, b, guess F, flatten-to F0, cycles, target rms dB)
 'petrol_idle': (lac_idle, 15.0, 27.0, 28.6, 29.0, 16, -21),   # Lacetti 1.4 petrol, ~870 rpm
 'petrol_high': (lac_drive, 12.8, 19.2, 114.0, 114.0, 80, -18), # Lacetti 1.4 under load, ~3400 rpm
 'diesel_idle': (hilux, 23.5, 25.05, 24.3, 24.4, 8, -20),       # Hilux diesel, ~730 rpm
 'diesel_high': (hilux, 48.8, 65.0, 96.0, 96.0, 90, -17),       # Hilux diesel held rev, ~2900 rpm
}
meta={}
for k,(x,a,b,g,F0,cyc,db) in specs.items():
    y,rng=flatten(x,a,b,g,F0)
    y=hp(y)
    per=4/F0; maxcyc=int((len(y)/SR-0.13)/per)
    cyc=min(cyc,maxcyc)
    # pick the steadiest stretch (least loudness wobble) for the loop
    L=int(round(cyc*per*SR))+int(0.12*SR); w=int(0.05*SR); best=(1e9,0.0)
    for s0 in np.arange(0,len(y)/SR-L/SR,0.1):
        seg=y[int(s0*SR):int(s0*SR)+L]
        r=20*np.log10(np.sqrt(np.mean(seg[:len(seg)//w*w].reshape(-1,w)**2,axis=1))+1e-9)
        best=min(best,(r.std(),s0))
    loop=make_loop(y,F0,cyc,start=best[1])
    loop=np.clip(norm(loop,db),-0.99,0.99)
    wavfile.write(OUT+f'{k}.wav',SR,(loop*32767).astype(np.int16))
    meta[k]={'start':round(float(best[1]),2),'F0':F0,'rpm':F0*30,'loopSec':len(loop)/SR,'srcF':[round(rng[0],1),round(rng[1],1)]}
    print(k,meta[k],'avail cycles',maxcyc)
json.dump(meta,open(OUT+'meta.json','w'),indent=1)
