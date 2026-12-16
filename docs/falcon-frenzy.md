# Frenzy · Falcon Neo handoff

The game ships with the animated Blender rig and all three audio clips enabled. The briefs below describe how to produce compatible replacements.

The browser test captures the [idle pose](screenshots/frenzy.jpg), [grab](screenshots/grab.jpg) and [bite](screenshots/bite.jpg) in the PATH food court.

## 1 · Model and animate

> In Blender, build an original animated first-person rig for a stylized horror arcade game set in Toronto’s underground in 2067. The player is a hooded scavenger wearing worn dark stitched gloves with padded knuckles and rolled cuffs. Sculpt two articulated hands and short sleeves, with believable finger joints, thumb opposition, creases and stitched fabric. Build upper and lower stylized teeth at the camera edges for a first-person eating transition. The centre must stay readable. The target is a walking shawarma. Use an unexported tapered wrap proxy to pose the grip. No actual food, enemy, background, camera or lights in the GLB.
>
> Deliver one self-contained `frenzy.glb` with embedded PBR materials, skinning and three named glTF animations. Keep an editable .blend and send a front-camera preview. Use metres in glTF, +Y up, camera at the origin looking down −Z, +X screen right, vertical FOV 86 degrees at 16:9. The rig attaches directly to the camera at identity. Keep visible surfaces farther than 0.035 m from the lens and within 0.27 m. No root motion. Use vanilla glTF 2.0, no Draco or external images. Name the white tintable sleeve material `Jacket`. Avoid an opaque full-screen plane.
>
> `Idle` is a seamless 2-second loop, hands curled at the lower corners, jaw out of frame. `Eat` is one 0.62-second action. Both hands reach at 0.00–0.14 s, close around a central wrap at 0.18 s, then pull it into the camera at 0.18–0.39 s. Guide the fingertips from x ±0.10 m, y −0.03 m, z −0.22 m to x ±0.065 m, y −0.04 m, z −0.11 m. Teeth enter from top and bottom edges, meet at 0.40 s and recoil. Restore the exact idle pose by 0.62 s. `Reach` is a separate 0.62-second empty grab or boss strike with no teeth. Bake keyframes on the rig and verify all three clips in the exported GLB.
>
> Preview the motion from the specified camera. Verify neither wrist is cut off, the two meshes do not intersect, and there is no jaw in the idle pose. Give me the GLB, blend and preview as separate files.

## 2 · Sound

> Make three original isolated short game sounds, no music, voice, ambience, silence at the start or clipping. Use mono 48 kHz 16-bit PCM WAV. `reach.wav` is a soft 0.16-second glove snap and fabric swoosh. `bite.wav` is 0.22 seconds with a crisp pita crunch and a muffled low cartoon chomp. `chew.wav` is a 0.16-second soft pickle crunch and swallow with a clean decay. Start each transient at the beginning of the file. Do not bake a pause or animation timeline into the sounds.

## 3 · Install

Place `frenzy.glb`, `reach.wav`, `bite.wav` and `chew.wav` in `assets/story/frenzy/`. Enable the delivered assets in [the manifest](../assets/story/frenzy/manifest.json) with `"model": true` and/or `"sound": true`. Reload the game. The game supplies the creature, camera pulse, lighting and timing. It plays the sounds at 0, 0.40 and 0.46 seconds into a successful grab. If Falcon cannot produce audio, keep sound disabled until those clips are ready.
