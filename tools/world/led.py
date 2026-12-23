"""LED advert atlas: 16 rows of 2048x64 px (32 m x 1 m). All names invented."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import subprocess, sys, math, random
out=sys.argv[1]; ff=lambda n: subprocess.check_output(['fc-match','-f','%{file}',n]).decode()
AN,AB=ff('Anton'),ff('Archivo Black'); BI=ff('Bitter:italic')
def FT(f,z):
    t=ImageFont.truetype(f,z)
    if f==BI:
        try: t.set_variation_by_axes([900])
        except Exception as e: print(e)
    return t
S=3; W,H=2048,64; im=Image.new('RGB',(W,H*16)); random.seed(4)
def grad(a,b,vert=False):
    g=Image.new('RGB',(W*S,H*S)); d=ImageDraw.Draw(g); n=(H if vert else W)*S
    for i in range(n):
        t=i/n if vert else .5-.5*math.cos(i/n*2*math.pi*2); c=tuple(int(a[k]*(1-t)+b[k]*t) for k in range(3)); d.line([(0,i),(W*S,i)] if vert else [(i,0),(i,H*S)],fill=c)
    return g
def icon(d,k,x,y,r,c,bg):
    if k=='sun': d.ellipse([x-r*.6,y-r*.6,x+r*.6,y+r*.6],fill=c); [d.line([x+math.cos(a)*r*.72,y+math.sin(a)*r*.72,x+math.cos(a)*r,y+math.sin(a)*r],fill=c,width=int(r*.14)) for a in [i*math.pi/5 for i in range(10)]]
    elif k=='mount': d.polygon([(x-r,y+r*.8),(x-r*.2,y-r*.8),(x+r*.25,y+r*.05),(x+r*.5,y-r*.3),(x+r*1.1,y+r*.8)],fill=c)
    elif k=='drop': d.pieslice([x-r*.65,y-r*.35,x+r*.65,y+r*.95],0,360,fill=c); d.polygon([(x,y-r),(x-r*.58,y+r*.1),(x+r*.58,y+r*.1)],fill=c)
    elif k=='bowl': d.pieslice([x-r,y-r,x+r,y+r],0,180,fill=c); [d.line([x+o*r,y-r*.15,x+o*r+r*.3,y-r*.9],fill=c,width=int(r*.13)) for o in(-.3,.1)]
    elif k=='ring': d.ellipse([x-r,y-r,x+r,y+r],outline=c,width=int(r*.28)); d.ellipse([x-r*.3,y-r*.3,x+r*.3,y+r*.3],fill=c)
    elif k=='bolt': d.polygon([(x+r*.3,y-r),(x-r*.6,y+r*.15),(x-r*.05,y+r*.15),(x-r*.3,y+r),(x+r*.6,y-r*.2),(x+r*.05,y-r*.2)],fill=c)
    elif k=='moon': d.ellipse([x-r,y-r,x+r,y+r],fill=c); d.ellipse([x-r*.45,y-r*1.1,x+r*1.35,y+r*.7],fill=bg)
    elif k=='fan': [d.pieslice([x-r*1.1,y-r*.8,x+r*1.1,y+r*1.4],200+i*24,200+i*24+18,fill=c) for i in range(6)]
    elif k=='leaf': d.chord([x-r*1.2,y-r*.55,x+r*.75,y+r*1.4],225,360,fill=c); d.chord([x-r*.75,y-r*1.4,x+r*1.2,y+r*.55],45,180,fill=c)
    elif k=='star': d.polygon([(x+math.cos(-math.pi/2+i*math.pi/5)*r*(1 if i%2==0 else .42),y+math.sin(-math.pi/2+i*math.pi/5)*r*(1 if i%2==0 else .42)) for i in range(10)],fill=c)
    elif k=='chev': [d.polygon([(x-r+o,y-r),(x-r*.4+o,y-r),(x+r*.4+o,y),(x-r*.4+o,y+r),(x-r+o,y+r),(x-r*.2+o,y)],fill=c) for o in(0,r*.9)]
ADS=[('JADE CLOUD TEA','STEEPED IN SKY',AN,'leaf',(4,60,46),(8,110,80),(235,255,225)),('IRON CRANE TOOLS','LIFT ANYTHING',AB,'chev',(20,20,24),(60,24,10),(255,150,40)),('LUCKY BUN CO.','STEAMED. NEVER STEAMED UP.',AB,'sun',(190,24,20),(220,60,20),(255,238,200)),
('NIMBUS NOODLES','LONGER THAN EXTRA TIME',AN,'bowl',(250,250,245),(210,232,255),(18,60,140)),('KOI & KETTLE','SINCE THIS MORNING',BI,'drop',(8,24,74),(14,70,150),(255,190,120)),('MOONGATE HOTELS','SLEEP LIKE A KEEPER',BI,'moon',(22,10,48),(66,22,96),(255,226,160)),
('TIGERLEAF ENERGY','ROAR RESPONSIBLY',AN,'bolt',(12,12,10),(28,60,6),(190,255,40)),('WOK ROCKET','DINNER AT MACH 2',AB,'star',(255,196,20),(255,130,10),(120,10,10)),('PAPER LANTERN AIR','FOLD. FLY. LAND.',AN,'fan',(235,240,248),(200,225,240),(200,30,40)),
('MOUNT PALM WATER','DRINK THE SUMMIT',AN,'mount',(6,90,130),(20,160,190),(255,255,255)),('SEVENFOLD STEEL','HAMMERED AGAIN',AB,'ring',(40,44,52),(80,88,100),(240,244,250)),('OX & ARROW INSURANCE','FOR FLYING TACKLES',BI,'star',(10,54,38),(8,88,56),(255,216,120)),
('VELVET TIGER RADIO','98.8 LOUD',AN,'bolt',(110,8,62),(190,20,90),(255,240,250)),('DRAGON STRIKE LEAGUE','FOOTBALL. UNLEASHED.',AN,'star',(8,10,16),(70,8,12),(255,196,80))]
for r,(a,b,f,ic,c0,c1,fg) in enumerate(ADS):
    g=grad(c0,c1); d=ImageDraw.Draw(g); x=30*S; f1=FT(f,46*S); f2=ImageFont.truetype(AN,24*S)
    w=d.textlength(a,font=f1)+d.textlength(b,font=f2)+(52+24+30+20)*S; n=max(2,round(W*S/(w+60*S))); step=W*S/n
    for i in range(n):
        x=i*step+(step-w)/2; icon(d,ic,x+26*S,H*S/2,22*S,fg,c0); x+=(52+24)*S; bb=d.textbbox((0,0),a,font=f1); d.text((x,H*S/2-(bb[1]+bb[3])/2),a,font=f1,fill=fg); x+=d.textlength(a,font=f1)+30*S
        d.rectangle([x-15*S,16*S,x-12*S,48*S],fill=fg); bb=d.textbbox((0,0),b,font=f2); d.text((x,H*S/2-(bb[1]+bb[3])/2),b,font=f2,fill=fg)
    im.paste(g.resize((W,H),Image.LANCZOS),(0,r*H))
g=Image.new('RGB',(W*S,H*S)); d=ImageDraw.Draw(g); f1=FT(AN,58*S); n=8
for i in range(n):
    x=(i+.12)*W*S/n; t='GOAL!'; bb=d.textbbox((0,0),t,font=f1); d.text((x,H*S/2-(bb[1]+bb[3])/2),t,font=f1,fill=(255,255,255)); [icon(d,'chev',x+(150+k*0)*S,H*S/2,18*S,(255,255,255),(0,0,0)) for k in range(1)]
im.paste(g.resize((W,H),Image.LANCZOS),(0,14*H))
im.save(f'{out}/led.webp',quality=88,method=6); print(im.size)
