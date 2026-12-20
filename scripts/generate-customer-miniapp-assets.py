"""Generate local vector-style UI assets. No runtime dependency in the miniapp."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / 'dispatch/customer-miniapp/assets'
ROOT.mkdir(parents=True, exist_ok=True)
GREEN = '#18705e'

def icon(name, color, size=96):
    image = Image.new('RGBA', (192, 192)); d = ImageDraw.Draw(image)
    w = 9
    if name == 'home':
        d.line([(35,85),(96,33),(157,85)], fill=color, width=w, joint='curve')
        d.line([(48,76),(48,156),(144,156),(144,76)], fill=color,width=w)
        d.line([(82,156),(82,113),(111,113),(111,156)],fill=color,width=w)
    elif name == 'orders':
        d.rounded_rectangle((48,28,147,163),radius=8,outline=color,width=w)
        for y in [65,96,128]: d.line((70,y,123,y),fill=color,width=w)
    elif name == 'profile':
        d.ellipse((66,28,126,88),outline=color,width=w)
        d.arc((36,104,156,203),180,360,fill=color,width=w)
        d.line((39,150,153,150),fill=color,width=w)
    elif name == 'print':
        d.rectangle((59,23,132,70),outline=color,width=w)
        d.rounded_rectangle((32,66,160,139),radius=13,outline=color,width=w)
        d.rectangle((60,111,132,170),fill='#ffffff',outline=color,width=w)
        d.line((76,137,116,137),fill=color,width=6)
        d.line((76,153,116,153),fill=color,width=6)
    elif name == 'food':
        d.line([(51,64),(36,160),(156,160),(141,64),(51,64)],fill=color,width=w,joint='curve')
        d.arc((67,26,125,105),180,360,fill=color,width=w)
        d.ellipse((64,86,73,95),fill=color);d.ellipse((119,86,128,95),fill=color)
    else:
        d.line([(96,25),(159,60),(159,132),(96,169),(33,132),(33,60),(96,25)],fill=color,width=w,joint='curve')
        d.line([(33,60),(96,96),(159,60)],fill=color,width=w)
        d.line((96,96,96,169),fill=color,width=w)
        d.line((65,43,128,79),fill=color,width=w)
    return image.resize((size,size),Image.Resampling.LANCZOS)

for name in ['home','orders','profile']:
    icon(name,'#748579',64).save(ROOT / ('tab-'+name+'.png'))
    icon(name,GREEN,64).save(ROOT / ('tab-'+name+'-active.png'))
for name,color in [('print',GREEN),('food','#b9733e'),('parcel','#816699')]:
    icon(name,color).save(ROOT / ('icon-'+name+'.png'))

hero = Image.new('RGBA',(500,360));d=ImageDraw.Draw(hero)
d.ellipse((50,293,458,336),fill='#dbe9df')
d.polygon([(147,31),(330,17),(340,209),(160,223)],fill='#ffffff')
for y in [67,92,117]:d.line((185,y,298,y-10),fill='#c5dbcd',width=9)
d.rounded_rectangle((103,139,397,283),radius=27,fill='#36836c')
d.rounded_rectangle((103,196,397,289),radius=20,fill='#25654f')
d.rounded_rectangle((152,219,355,242),radius=6,fill='#184f3f')
d.polygon([(174,233),(333,233),(345,325),(162,325)],fill='#ffffff')
for y in [259,281,302]:d.line((192,y,309,y),fill='#c3d7ca',width=6)
d.ellipse((359,173,371,185),fill='#bfe0cb')
d.polygon([(27,236),(72,211),(117,236),(72,263)],fill='#f2be89')
d.polygon([(27,236),(72,263),(72,312),(27,286)],fill='#e8a568')
d.polygon([(72,263),(117,236),(117,286),(72,312)],fill='#d99355')
hero.save(ROOT/'hero.png')

photo=Image.new('RGB',(960,640),'#e7f0e8');d=ImageDraw.Draw(photo)
d.rectangle((555,75,825,535),fill='#d3e2d5');d.rectangle((576,96,804,521),fill='#51765b')
d.rectangle((305,348,530,526),fill='#b98b59',outline='#8f693f',width=5)
fontpath='C:/Windows/Fonts/msyh.ttc'
font=ImageFont.truetype(fontpath,38);small=ImageFont.truetype(fontpath,24)
d.text((55,55),'演示照片',font=font,fill='#203d2d')
d.text((55,120),'寝室门口 / 快递取件 · 非真实配送',font=small,fill='#203d2d')
d.rectangle((0,552,960,640),fill='#ffffff')
d.text((55,577),'仅供小程序初稿演示，不作为真实配送凭证',font=small,fill='#36543e')
photo.save(ROOT/'demo-photo.png',optimize=True)
print('Generated',len(list(ROOT.glob('*.png'))),'miniapp UI assets')
