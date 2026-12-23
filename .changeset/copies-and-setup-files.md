---
"@mark1russell7/rigor-mutation": minor
---

A package of the lane can have `copies`: folders of the repository that the lane puts into the folder of the package before a run. The tests of one package thus detect the mutants of a different package. `load-check --collect` also fails for a setup file that loads a mutated file under Vitest 5, unless `mutatedSetups` gives its reason. MINOR: the new fault can fail a lane that passed before.
