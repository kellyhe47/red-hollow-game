"""Compose shambler card views exactly as client/src/view/binder.ts does.

  plane world size            = height            (square, feet row -> ground)
  k (standing anim frames)    = clamp(ref.px_height / spec.px_height, 0.8, 1.2)
  k (facing + death frames)   = 1
  plane bottom (world y)      = -k * (1 - feet_y/1023) * height
  alpha test                  = resolver alphaCutOff (shambler: 0.08)
"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw

ROOT="/Users/kellyhe/Documents/gauntlet/week8-gamev2"
CARDS=f"{ROOT}/art/characters/cards/shambler"
MAN=json.load(open(f"{ROOT}/art/characters/cards/manifest.json"))["shambler"]
HEIGHT=2.7; CUTOFF=0.08; SCALE=300           # px per world unit
PLANE=int(HEIGHT*SCALE)
REF=MAN[MAN["facing_map"]["SE"]]             # threequarter

def compose(view, ground_y, cell_w, grounded=None):
    spec=MAN[view]
    if grounded is None: grounded=view.startswith("anim_death")
    k=1.0 if (grounded or not view.startswith("anim_")) else \
      min(1.2, max(0.8, REF["px_height"]/spec["px_height"]))
    im=Image.open(f"{CARDS}/{view}.png").convert("RGBA")
    a=np.array(im); a[...,3]=np.where(a[...,3] > CUTOFF*255, a[...,3], 0)
    size=int(round(PLANE*k))
    im=Image.fromarray(a).resize((size,size), Image.LANCZOS)
    bottom=ground_y+int(round(k*(1-spec["feet_y"]/1023)*PLANE))
    return im, (cell_w//2-size//2, bottom-size), k, spec

def sheet(views, out, title):
    CW=int(PLANE*0.78); GY=int(PLANE*0.97); H=GY+90
    img=Image.new("RGB",(CW*len(views),H),(24,17,13)); d=ImageDraw.Draw(img)
    for i,(v,label) in enumerate(views):
        cell=Image.new("RGBA",(CW,H),(0,0,0,0))
        fr,pos,k,spec=compose(v,GY,CW)
        cell.alpha_composite(fr,pos)
        base=Image.new("RGBA",(CW,H),(44,32,26,255)); base.alpha_composite(cell)
        img.paste(base.convert("RGB"),(CW*i,0))
        d.line([(CW*i,GY),(CW*(i+1),GY)],fill=(0,150,220),width=2)
        d.text((CW*i+6,6),label,fill=(255,214,168))
        d.text((CW*i+6,GY+10),f"feet_y {spec['feet_y']}  px_h {spec['px_height']}  k {k:.3f}",fill=(150,130,110))
        d.text((CW*i+6,GY+28),f"world_h {spec['px_height']/1024*HEIGHT*k:.3f}",fill=(150,130,110))
    img.save(out); print(out)

sheet([("threequarter","SE facing (ref)"),("anim_walk_a","walk_a"),("anim_walk_b","walk_b"),
       ("anim_ready","ready"),("anim_fire","fire"),("anim_death_fall","death_fall"),
       ("anim_death_slump","death_slump")], sys.argv[1] if len(sys.argv)>1 else "ENGINE_sheet.png","")
