import React from "react";
import { Composition } from "remotion";
import { FPS } from "./kit";
import { AskMe, Hero, Keys } from "./films";
import { TendFilm, TOTAL } from "./tend-film";

export const Root: React.FC = () => (
  <>
    <Composition id="tend-film" component={TendFilm} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
    <Composition id="tend-launch" component={Hero.Comp} durationInFrames={Hero.total} fps={FPS} width={1920} height={1080} />
    <Composition id="tend-ask-me-first" component={AskMe.Comp} durationInFrames={AskMe.total} fps={FPS} width={1920} height={1080} />
    <Composition id="tend-your-keys" component={Keys.Comp} durationInFrames={Keys.total} fps={FPS} width={1920} height={1080} />
  </>
);
