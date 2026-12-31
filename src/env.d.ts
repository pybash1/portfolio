/// <reference path="../.astro/types.d.ts" />

declare namespace App {
  interface Locals {
    /** The dot-matrix lines already drawn on the page (DotMatrix.astro). */
    drawnDots?: Set<string>;
  }
}
