# @mark1russell7/rigor-bench

## 0.3.38

### Patch Changes

- c9cf238: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.37

### Patch Changes

- 769927c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.36

### Patch Changes

- eaf9370: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.35

### Patch Changes

- e90be08: Read each output that grows in chunks. `superviseCases` reads only the new bytes of the progress file at each poll, and a bad line gives a `SyntaxError` with the file, the line, the fault and the start of the line. The deopt count of `eventProbe` reads only the new bytes of the trace. `codeStamp` hashes each data file in chunks, with the same hash as before. The READMEs give the size where each reader fails.
- f2ac7ed: The shells of `PEAK_SCRIPT` and `SAMPLE_SCRIPT` give the child the `oom_score_adj` 1000. The sampler gets the middle value between the value of the shell and 1000.
  
  The memory limit of a container can stop one more process after the child. This occurs when the sampler starts a `sleep` before the kernel frees the memory of the child. The limit then stopped the shell or the init at times, and a child at the limit got the code 137 with no `cgroupPeak`. With this change, the limit stops the sampler or its `sleep`, and the shell writes the line.
  
  The stop of the sampler sends `KILL` to its last `sleep`, not `TERM`. A `TERM` immediately after the fork of a `sleep` had no effect. The `sleep` then kept the output of the child open to the end of its interval.
- 846e11c: The sampler of `SAMPLE_SCRIPT` writes no job message of the shell to the stderr of the child. A child that ends at once can stop the sampler before the sampler sets its trap, and dash then wrote `Terminated`.
  
  The stop of the sampler also stops a `sleep` that started just before the stop. The trap stops `$!`, not a copy of the number of the previous `sleep`. Thus no `sleep` keeps the output of the child open to the end of its interval.

## 0.3.34

### Patch Changes

- 3bc97d4: Add the record of a gate run (`gate-run/1`): `gateRecord`, `readGateRecord`, `writeGateRecord`, the record cases of a limit verdict and of a budget verdict, and the margin of each case to its limit. The bin `rigor-gate-line` writes the record with `--record-dir` or the variable `GATE_RECORD_DIR`.

## 0.3.33

### Patch Changes

- 83023dd: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.32

### Patch Changes

- 5617ea4: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.31

### Patch Changes

- d3a7095: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.3.30

### Patch Changes

- 1c00910: The entry `/fresh` exports `limitStopOf`, `LimitStop` and `HEAP_OUT`. The function `limitStopOf` gives the limit that stopped a child: `time`, `memory` or `heap`. A heap stop is the fatal error of V8 at its heap limit, in `stderr` or in `stdout`. V8 sets this limit from the memory of the container, so it can stop a child below the memory limit of the container. The fresh runner uses the function for its skips.

## 0.3.29

### Patch Changes

- c1ac6c1: `containerStart` has the option `sampleMs`, with `peak: true`. A sampler in the container reads the working set at this interval: `memory.current` minus `inactive_file`. The end of each child has the largest sample in `cgroupWorkingSet`. The working set does not count the inactive page cache, so a memory limit from it can go up. `SAMPLE_SCRIPT` and `SAMPLE_MS` come from `/fresh`.
- 51b9b1f: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.3.28

### Patch Changes

- 5125826: The limits of a child have the option `input`: the bytes that the child reads on its standard input. `startProcess` writes them to a pipe, and then closes the pipe. A child that ends before it reads each byte is not a fault. `containerStart` gives a child with an `input` the flag `docker run --interactive`, so the child in the container reads the input. `containerArgv` has the new parameter `interactive`. PATCH: a new option and a new optional parameter before 1.0.0.

## 0.3.27

### Patch Changes

- 79e5ee4: `containerStart` has the option `peak`. With it, the end of each child has `cgroupPeak`: the memory peak of the cgroup of its container, in bytes. A shell of the image starts the child, and then reads `memory.peak` and the count `oom_kill` of the cgroup. A count above 0 gives `oomKilled: true`, also when the field `OOMKilled` of Docker misses the stop. The entry `/fresh` exports the script of the shell as `PEAK_SCRIPT`. PATCH: a new option and a new export before 1.0.0.

## 0.3.26

### Patch Changes

- f07c56f: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.25

### Patch Changes

- 5747b3c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.24

### Patch Changes

- e156d84: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- 26f9982: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.23

### Patch Changes

- a781632: The child types of the fresh-process runner are in the leaf module child-types.ts. The modules of the runner have no import cycle. The root entry exports the same names.
