# @mark1russell7/rigor-statistics

## 0.2.39

### Patch Changes

- f4977e6: The functions `survivalDraw` and `survivalBootstrap` give a parametric bootstrap of Kaplan-Meier curves from their Greenwood reads. Use them for the interval of a statistic that is not smooth, for example the maximum of two chances.

## 0.2.38

### Patch Changes

- ee948a5: The functions `greenwoodRead`, `survivalDifferenceOf` and `survivalCombination` give the Greenwood standard error of a weighted sum of Kaplan-Meier reads, with no full curve.

## 0.2.37

### Patch Changes

- 40ae7dc: The function `survivalDifference` gives the change of one Kaplan-Meier curve between two times. It gives the Greenwood standard error with the covariance of the two reads, and a pointwise Wald interval.
