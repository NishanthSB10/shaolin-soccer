"""Neon sign atlas (original names, OFL fonts): 4x4 cells of 512x256 (wide) used by harbor. signs.webp"""
import sys, subprocess, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
out=sys.argv[1]; ff=lambda n: subprocess.check_output(['fc-match','-f','%{file}',n]).decode(); AN,AB,CJ=ff('Anton'),ff('Archivo Black'),'/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
P=(255,30,110);C=(40,225,255);O=(255,130,30);Y=(255,214,70);G=(60,255,160);V=(170,80,255);W=(235,245,255)
S=[('WOK ROCKET','飛鍋',O,C),('NIMBUS NOODLES','雲麺',C,P),('LUCKY BUN CO.','福包',P,Y),('MOONGATE HOTEL','月門',Y,V),('VELVET TIGER 98.8','虎',P,C),('JADE CLOUD TEA','玉雲茶',G,W),('NIGHT MARKET','夜市',P,Y),('KOI & KETTLE','鯉',O,C),('KUNG-FU FOOTBALL','功夫蹴球',C,Y),('SEVENFOLD STEEL','七鋼',W,P),('TIGERLEAF','葉虎',G,Y),('PAPER LANTERN AIR','紙灯',O,W),('ARCADE 88','遊戯',V,C),('HARBOR GRILL','港',Y,P),('SILK & VINYL','絹',P,G),('RAIN CHECK BAR','雨',C,V)]
A=Image.new('RGB',(2048,1024))
def neon(sz,draw):
    core=Image.new('RGB',sz); draw(ImageDraw.Draw(core)); g1=core.filter(ImageFilter.GaussianBlur(5)); g2=core.filter(ImageFilter.GaussianBlur(16)); r=ImageChops.add(core,g1.point(lambda v:min(255,int(v*.75)))); return ImageChops.add(r,g2.point(lambda v:min(255,int(v*.6))))
for i,(t,cj,c1,c2) in enumerate(S):
    def d_(d):
        d.rounded_rectangle([14,14,497,241],26,outline=c2,width=6); f=ImageFont.truetype(CJ,118 if len(cj)<3 else 100); b=d.textbbox((0,0),cj,font=f); d.text((256-(b[0]+b[2])/2,92-(b[1]+b[3])/2),cj,font=f,fill=c1)
        z=58
        while True:
            f=ImageFont.truetype(AN,z); b=d.textbbox((0,0),t,font=f)
            if b[2]-b[0]<430: break
            z-=2
        d.text((256-(b[0]+b[2])/2,196-(b[1]+b[3])/2),t,font=f,fill=c2 if i%2 else W)
    A.paste(neon((512,256),d_),((i%4)*512,(i//4)*256))
A.save(f'{out}/signs.webp',quality=86,method=6); A.resize((1024,512)).save('/tmp/signs.png')
