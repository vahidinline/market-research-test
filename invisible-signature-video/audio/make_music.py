"""Original synthesised soundtrack. Twinkle melody and Beethoven's 5th motif are public domain.
Writes public/music.wav and src/data/score.json (note events, loudness and waveform per frame)."""
import json, sys, numpy as np
from scipy.signal import fftconvolve, butter, sosfilt
from scipy.io import wavfile
SR=44100; DUR=60; FPS=30; N=SR*DUR
rng=np.random.default_rng(7)
dry=np.zeros((N,2)); wet=np.zeros((N,2)); events=[]
f=lambda m:440*2**((m-69)/12)
def lp(x,c,o=2): return sosfilt(butter(o,min(c,SR*.45),fs=SR,output='sos'),x)
def bp(x,a,b): return sosfilt(butter(2,[a,b],'band',fs=SR,output='sos'),x)
def add(x,t,pan=0,rev=.3,g=1):
    i=int(t*SR); x=x[:max(0,N-i)]*g
    st=np.stack([x*np.cos((pan+1)*np.pi/4),x*np.sin((pan+1)*np.pi/4)],1)
    dry[i:i+len(x)]+=st; wet[i:i+len(x)]+=st*rev
def env(n,a,r):
    e=np.ones(n); a=max(1,int(a*SR)); r=max(1,int(r*SR)); a=min(a,n); r=min(r,n)
    e[:a]*=np.linspace(0,1,a)**1.3; e[-r:]*=np.linspace(1,0,r)**1.6; return e
def piano(m,d,v):
    L=min(d+.5,4.5); t=np.arange(int(L*SR))/SR; f0=f(m); y=0*t
    for k in range(1,16):
        fk=f0*k*np.sqrt(1+.0004*k*k)
        if fk>14000: break
        a=(1/k**(1.9-.8*v))*(abs(np.sin(np.pi*k*.13))+.1)
        dec=(.9+.28*k)*(f0/262)**.45
        for det in(-.0004,.0005): y+=a*np.sin(2*np.pi*fk*(1+det)*t+k)*(.7*np.exp(-dec*2.2*t)+.3*np.exp(-dec*.5*t))
    y+=lp(rng.normal(size=len(t)),900)*np.exp(-60*t)*.25*v
    return y*env(len(t),.002,.4)*.42*v
def harpsi(m,d,v):
    L=min(d*1.0+.12,2.8); t=np.arange(int(L*SR))/SR; f0=f(m); y=0*t
    for mul,g in((1,1),(2,.45)):
        for k in range(1,34):
            fk=f0*mul*k*np.sqrt(1+.00006*k*k)
            if fk>15000: break
            y+=g*abs(np.sin(np.pi*k*.11))/k**.85*np.sin(2*np.pi*fk*t+k*k)*np.exp(-(1.3+.22*k)*t)
    y+=bp(rng.normal(size=len(t)),2500,8000)*np.exp(-180*t)*.5
    return y*env(len(t),.001,.1)*.17*v
def organ(m,d,v):
    t=np.arange(int((d+.15)*SR))/SR; f0=f(m)
    y=sum(a*np.sin(2*np.pi*f0*h*(1+.0006*np.sin(i))*t+i) for i,(h,a) in enumerate([(.5,.4),(1,1),(2,.7),(3,.3),(4,.4),(6,.15),(8,.18)]) if f0*h<14000)
    return y*env(len(t),.04,.14)*.13*v
def saws(m,d,v,bright,voices,a,r,vib=.0025):
    t=np.arange(int((d+r)*SR))/SR; f0=f(m); y=0*t
    for u in range(voices):
        ph=2*np.pi*f0*(1+rng.normal()*.0022)*(t+vib/(2*np.pi*5.3)*np.sin(2*np.pi*(5.3+rng.normal()*.3)*t+u))+rng.uniform(0,6.28)
        saw=(ph/np.pi)%2-1; y+=saw
    y=lp(lp(y/voices**.6,bright),bright*1.8)
    return y*env(len(t),a,r)*v
strings=lambda m,d,v:saws(m,d,v*.36,900+3800*v,6,.035,.22)
spicc=lambda m,d,v:saws(m,.09,v*.42,1000+3200*v,4,.008,.12)
def brass(m,d,v):
    n=saws(m,d,v*.42,500+1700*v,4,.07,.3,.001); return np.tanh(n*1.7)*.7
def boom(v,f0=42,L=2.2):
    t=np.arange(int(L*SR))/SR
    y=np.sin(2*np.pi*(f0*t+7*(1-np.exp(-14*t))))*np.exp(-2.1*t)+lp(rng.normal(size=len(t)),240)*np.exp(-7*t)*1.3
    return np.tanh(y*1.4)*env(len(t),.002,.3)*.75*v
def timp(m,v):
    t=np.arange(int(1.3*SR))/SR; f0=f(m)
    return (sum(a*np.sin(2*np.pi*f0*r*t)*np.exp(-d*t) for r,a,d in((1,1,3),(1.5,.5,4),(2,.3,6)))+lp(rng.normal(size=len(t)),700)*np.exp(-35*t))*.45*v
def tick(v,hi=True):
    t=np.arange(int(.06*SR))/SR
    return (np.sin(2*np.pi*(2600 if hi else 1900)*t)+bp(rng.normal(size=len(t)),3000,9000))*np.exp(-130*t)*.24*v
INS=dict(piano=piano,harpsi=harpsi,organ=organ,strings=strings,spicc=spicc,brass=brass)
def note(ins,m,t,d,v=.8,pan=0,rev=.3,tag=None):
    add(INS[ins](m,d,v),t,pan,rev)
    if tag: events.append(dict(s=tag,t=round(t,3),d=round(d,3),m=m))
def tutti(ms,t,d,v=1):
    for i,m in enumerate(ms):
        note('strings',m,t,d,v,(-.6+1.2*i/max(1,len(ms)-1)),.4)
        if m<72: note('brass',m,t,d,v*.55,0,.4)
def hit(tag,t): events.append(dict(s=tag,t=round(t,3),d=0,m=0))

# --- hook: 5th symphony motif
for i in range(3):
    tutti([43,55,67],.25+.2*i,.12); hit('hook',.25+.2*i)
tutti([39,51,63],.85,1.0); hit('hook',.85); add(timp(39,.8),.85)
for i in range(3):
    tutti([41,53,65],2.1+.2*i,.12); hit('hook',2.1+.2*i)
tutti([38,50,62],2.7,1.0); hit('hook',2.7); add(timp(38,.8),2.7)
# --- pen
n=int(2.8*SR); t=np.arange(n)/SR
add(bp(rng.normal(size=n),1800,6500)*(np.abs(np.sin(2*np.pi*1.7*t+.6*np.sin(5*t)))**1.5)*env(n,.1,.2)*.10,5.0,.1,.15)
for m in(48,55,60,64): note('strings',m,4.7,4.8,.13,0,.6)
# --- plain tune
TW=[60,60,67,67,69,69,67]
for i,m in enumerate(TW): note('piano',m+12,10.3+.56*i,.5 if i<6 else 1.5,.62,0,.35,'plain')
# --- Bach
B=.55; T=15.0; k=lambda b:T+b*B
sop=[(0,72,1),(1,72,1),(2,79,.25),(2.25,81,.25),(2.5,79,.5),(3,79,1),(4,81,1),(5,81,1),(6,79,2),(8,77,1),(9,77,1),(10,76,1),(11,76,1),(12,74,1),(13,74,.25),(13.25,76,.25),(13.5,74,.25),(13.75,72,.25),(14,72,2),(16,72,3)]
for b,m,d in sop: note('harpsi',m,k(b),d*B,1.0,-.25,.4,'b0')
alto=[65,67,69,65,72,71,69,72,64,67,72,67,72,71,69,67,69,74,72,74,71,67,69,71,72,67,69,71,72,71,72,69,71,69,67,69,71,67,65,62,64,62,64,65,67,65,64,67]
for i,m in enumerate(alto): note('harpsi',m,k(4+i/4),B/4,.8,.3,.4,'b1')
bass=[50,53,55,47,48,52,45,48,43,45,47,43,48,43,48,52]
for i,m in enumerate(bass): note('harpsi',m,k(8+i/2),B/2,1.05,0,.4,'b2'); note('organ',m,k(8+i/2),B/2,.35,0,.5)
note('organ',43,k(12),2*B,.9,0,.6,'b3'); note('organ',36,k(14),5*B,1.0,0,.6,'b3')
for m in(48,55,64,72,76): note('organ',m,k(16),3*B,.55,0,.6)
for i,m in enumerate((64,67,76)): note('harpsi',m,k(16)+.03*i,3*B,.8,.2,.5)
# --- Beethoven
for i,m in enumerate((60,60,67,67)):
    note('piano',m,26.45+.37*i,.2,.34,0,.3,'v')
    note('piano',m-12 if i<2 else 51,26.45+.37*i,.2,.2,0,.3)
def sf(ms,t,d,v=1): tutti(ms,t,d,v); hit('sf',t); add(timp(ms[0]%12+36,1),t,0,.4); add(boom(.3,60,.8),t)
sf([41,53,60,65,68,80],28.1,.22); sf([41,53,60,65,68,80],28.55,.22); sf([36,51,60,63,67,79],29.0,.75)
for i,m in enumerate((65,65,63,63)): note('piano',m,30.35+.37*i,.2,.32,0,.3,'v'); note('piano',m-15 if i<2 else 48,30.35+.37*i,.2,.2)
def motif(t,a,ch,q=.16,L=.42):
    for i in range(3): tutti(a,t+q*i,.09,.85); hit('v',t+q*i)
    sf(ch,t+3*q,L)
motif(32.1,[36,60,72],[43,55,63,67,79]); motif(33.05,[38,62,74],[41,56,59,68,80]); motif(34.0,[39,63,75],[36,60,67,72,84])
motif(34.95,[43,67,79],[43,59,65,74,83],.13,.5)
sf([36,48,60,63,67,72,84],36.2,.4)
# --- cinematic build, original progression
Z=37.0; ch=[(36,[60,63,67]),(39,[58,63,67]),(41,[60,65,68]),(43,[59,62,67]),(44,[60,63,68]),(43,[59,65,67])]
mel=[60,60,67,67,68,68,67,67,65,65,62,62]
for i in range(23): add(tick(.5+.02*i,i%2==0),Z+.5*i,.3*(-1)**i,.25); hit('tick',Z+.5*i)
for b,(lo,c) in enumerate(ch):
    t0=Z+2*b; g=[.0,.4,.55,.7,.85,1][b]; L=2 if b<5 else 1.5
    note('organ',lo,t0,L,.35+.12*b,0,.6)
    if g:
        pat=[0,2,1,2,0,2,1,2]
        for s in range(int(L*4)): 
            note('spicc',c[pat[s%8]],t0+.25*s,.1,g*.8,-.4,.4,'z')
            if b>2: note('spicc',c[pat[(s+3)%8]]+12,t0+.25*s,.1,g*.6,.5,.4)
    if b>=1: note('strings',lo+12,t0,L,.25+.1*b,-.2,.6)
    if b>=3:
        for m in(lo,lo+7,lo+12): note('brass',m,t0,L,.35+.17*(b-2),0,.5)
        for m in c: note('strings',m+12,t0,L,.2+.1*(b-2),.3,.6)
    if b>=2: add(boom(.35+.16*(b-1)),t0,0,.5); hit('boom',t0)
    if b>=4: add(boom(.6),t0+1,0,.5); hit('boom',t0+1)
for i,m in enumerate(mel):
    if i==11: continue
    L=1 if i<10 else 1.5
    v=.3+.055*i; ins='piano' if i<4 else 'strings'
    note(ins,m+12,Z+i,L,.55 if i<4 else v,0,.6,'zm')
    if i>=6: note('brass',m,Z+i,L,v,0,.5)
n=int(3.4*SR); t=np.arange(n)/SR; r=rng.normal(size=n)
add((lp(r,500)*(1-t/3.4)+bp(r,1500,6000)*(t/3.4))*(t/3.4)**2.5*.30,45.1,0,.3)
cut=int(48.5*SR)
# --- recap
for i,m in enumerate(TW):
    note('harpsi',m+12,49.2+.2*i,.18,1,0,.35,'r0'); note('harpsi',[52,55,48,52,53,57,52][i],49.3+.2*i,.1,.8,.3,.35)
    if i<3: tutti([48+(m-60),m,m+12],51.0+.16*i,.09,.8)
    events.append(dict(s='r1',t=round(51.0+.2*i,3),d=.2,m=m)); events.append(dict(s='r2',t=round(52.8+.2*i,3),d=.2,m=m))
sf([39,51,60,67,79],51.48,.7)
add(boom(.9),52.8,0,.6)
for i in range(7): note('spicc',[60,67,63,67,60,67,63][i],52.8+.2*i,.1,.8,-.3,.4)
for m in(36,43,48,60,67): note('brass',m,52.8,1.3,.6,0,.6)
note('piano',72,55.9,2.8,.6,0,.5,'last')
# --- space and master
L=int(2.4*SR); tt=np.arange(L)/SR; W=np.zeros((N,2))
for c in range(2):
    ir=lp(rng.normal(size=L),5200,1)*np.exp(-2.9*tt); ir[:int(.012*SR)]=0; ir/=np.sqrt((ir**2).sum())
    src=wet[:,c].copy(); W[:cut,c]=fftconvolve(src[:cut],ir)[:cut]
    W[cut:,c]=fftconvolve(src[cut:],ir)[:N-cut]
mix=dry+W*.9
fade=int(.03*SR); mix[cut-fade:cut]*=np.linspace(1,0,fade)[:,None]; mix[cut:int(49.1*SR)]=0
mix[int(59.2*SR):]*=np.linspace(1,0,N-int(59.2*SR))[:,None]
mix=sosfilt(butter(2,28,'high',fs=SR,output='sos'),mix,axis=0)
# gentle section balance so quiet parts survive phone speakers
def rms(a,b): return np.sqrt((mix[int(a*SR):int(b*SR)]**2).mean())
print({s:round(20*np.log10(rms(a,b)),1) for s,a,b in(('hook',0,4),('plain',10,15),('bach',15,26),('beet',26,37),('zim',37,48.5),('recap',49,55))})
g=np.ones(N)
for a,b,dbt in((0,4,-15),(4,10,-34),(10,15,-20),(15,26,-17),(26,37,-15.5),(37,48.5,-14),(49.1,55,-15.5),(55,60,-24)):
    g[int(a*SR):int(b*SR)]=10**(dbt/20)/rms(a,b)
g=np.convolve(np.pad(g,2000,'edge'),np.ones(2001)/2001,'same')[2000:-2000]
mix=np.tanh(mix*g[:,None]*1.0)*.89
wavfile.write('public/music.wav',SR,(mix*32767).astype(np.int16))
mono=mix.mean(1); hop=SR//FPS; P=90
lev=[]; wave=[]
for i in range(DUR*FPS):
    seg=mono[max(0,i*hop-hop//2):][:hop*2]; lev.append(round(float(np.sqrt((seg**2).mean())),3))
    w=mono[i*hop:i*hop+hop]; w=w[:P*16].reshape(P,-1).mean(1) if len(w)>=P*16 else np.zeros(P)
    wave.append([int(x*100) for x in w])
json.dump(dict(events=sorted(events,key=lambda e:e['t']),level=lev,wave=wave),open('src/data/score.json','w'),separators=(',',':'))
print('peak',abs(mix).max(),'events',len(events))
