# Rubik's Cube Solver — make.fun entry

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/stfu-onad/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/stfu-onad/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)

A from-scratch Kociemba two-phase Rubik's cube solver in a single `main.ts`
(Node 22, erasable TypeScript, no dependencies, no network). It reads
`/input/<id>/cube.txt` (54-letter facelet strings) and writes
`/output/<id>/solution.txt` for all 10 instances in one run.

How it works: cubie model with twist / flip / slice coordinates, pruning
tables generated at runtime (BFS over (slice, twist) and (slice, flip) for
phase 1; corner×slice-edge and edge×slice-edge pairs for phase 2), IDA*
phase-1 search over many candidate solutions ranked by their phase-2 lower
bound, then minimal phase-2 search. Both the cube and its inverse are tried
and the shorter answer wins. The search is bounded by a deterministic node
count, never the wall clock, so two runs produce identical bytes.

Practice score 671,986 vs house baseline 585,405 (n=10, kit scorer).

Run: `MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts`
