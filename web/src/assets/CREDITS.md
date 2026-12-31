# 3D assets

`player.glb`, `skin.jpg`, `skin-normal.jpg`, `hair.jpg` and `eye.jpg` are built from free sources that allow commercial use.

By [Quaternius](https://quaternius.com), CC0 1.0 (public domain):

- [Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) (Standard): body, hair, textures.
- [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) (Standard): idle, walk, jog, sprint.
- [Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html) (Standard): slide, throw, fall and get up.

From the [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu) (free for research and commercial projects),
using the [BVH conversion by Bruce Hahne](https://github.com/una-dinosauria/cmu-mocap):

- Trials 10_02, 10_03 and 11_01 (soccer kicks): pass, drive/cross, shot.
- Trials 78_26 and 78_27 (defensive footwork): marking stance and side shuffles.

> The data used in this project was obtained from mocap.cs.cmu.edu.
> The database was created with funding from NSF EIA-0196217.

The kit was generated from the body by `tools/build-player.mjs`, which also converts the clips. Headers, ball control, standing
tackles, dives and catches (hands solved onto the ball) are code, in `src/drill/player.ts`.
