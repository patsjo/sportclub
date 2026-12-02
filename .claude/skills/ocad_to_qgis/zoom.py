import sys; from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS=None
S=sys.argv[1]; src=sys.argv[2]
im=Image.open(src).convert("RGBA")
bg=Image.new("RGBA",im.size,(40,40,40,255))
for spec in sys.argv[3:]:
    name,x0,y0,x1,y1=spec.split(","); x0,y0,x1,y1=map(int,(x0,y0,x1,y1))
    c=im.crop((x0,y0,x1,y1)); b=Image.new("RGBA",c.size,(40,40,40,255)); b.alpha_composite(c); c=b.convert("RGB")
    sc=max(1,max(c.width,c.height)/1100); c=c.resize((int(c.width/sc),int(c.height/sc)),Image.LANCZOS)
    d=ImageDraw.Draw(c); step=100
    for x in range((x0//step+1)*step,x1,step):
        X=(x-x0)/sc; d.line([(X,0),(X,c.height)],fill=(255,0,0) if x%500==0 else (255,150,150),width=2 if x%500==0 else 1)
        if x%500==0: d.text((X+3,3),str(x),fill=(200,0,0))
    for y in range((y0//step+1)*step,y1,step):
        Y=(y-y0)/sc; d.line([(0,Y),(c.width,Y)],fill=(255,0,0) if y%500==0 else (255,150,150),width=2 if y%500==0 else 1)
        if y%500==0: d.text((3,Y+3),str(y),fill=(200,0,0))
    c.save(f"{S}/z_{name}.png")
