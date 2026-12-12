#!/usr/bin/env bash
# Full render: 3 parallel chunks per format at deviceScaleFactor 2, then one final encode with the master mix.
# Usage: bash render_all.sh [169] [916]
set -euo pipefail
cd "$(dirname "$0")"
FRAMES=2520   # 42 s x 60 fps
MIX=../audio/stems/master_48k24.wav
mkdir -p out/chunks ../deliverables
for FMT in "${@:-169 916}"; do
  STEP=$(( (FRAMES + 2) / 3 ))
  for k in 0 1 2; do
    A=$(( k * STEP )); B=$(( (k + 1) * STEP )); (( B > FRAMES )) && B=$FRAMES
    node render.mjs chunk "$FMT" 2 "$A" "$B" "out/chunks/${FMT}_$k.mp4" &
  done
  wait
  printf "file 'chunks/${FMT}_%s.mp4'\n" 0 1 2 > "out/${FMT}_list.txt"
  N=$(for k in 0 1 2; do ffprobe -v error -count_frames -select_streams v -show_entries stream=nb_read_frames -of csv=p=0 "out/chunks/${FMT}_$k.mp4"; done | paste -sd+ | bc)
  [[ "$N" == "$FRAMES" ]] || { echo "frame count $N != $FRAMES"; exit 1; }
  if [[ $FMT == 169 ]]; then OUT=../deliverables/TEND_film001_word-for-word_16x9_2160p60.mp4; else OUT=../deliverables/TEND_film001_word-for-word_9x16_2160x3840p60.mp4; fi
  ffmpeg -loglevel error -y -f concat -safe 0 -i "out/${FMT}_list.txt" -i "$MIX" -map 0:v -map 1:a \
    -vf "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p" -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
    -c:v libx264 -preset slow -crf 16 -profile:v high -r 60 -c:a aac -b:a 256k -ar 48000 -movflags +faststart "$OUT"
  echo "wrote $OUT"
done
