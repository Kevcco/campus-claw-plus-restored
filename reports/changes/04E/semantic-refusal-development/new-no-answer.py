ROWS=[
('unreported_numerical_counterfactual','What posterior mean does the train-count excerpt report after observing locomotive number 127 under its power-law prior?','The excerpt does not report that observation and posterior mean. A new computation is not an existing supporting passage.',['127','power']),
('unreported_numerical_counterfactual','What credible interval is reported for the Weibull scale after fixing the shape to 1.7 and the censoring threshold to 2.3?','The supplied Weibull excerpts do not report this joint counterfactual setting and interval.',['1.7','2.3']),
('unreported_numerical_counterfactual','What observed chess win fraction is reported for opponents separated by 73 rating points?','The rating exercise describes a probability model, not an observed empirical win fraction at this rating gap.',['73','chess']),
('unreported_numerical_counterfactual','What measured median error does the NSFG excerpt report after seven percent of birth weights are deliberately switched to the wrong units?','No such seven-percent NSFG contamination experiment or resulting median error is reported.',['seven percent','median']),
('unreported_numerical_counterfactual','What posterior undiscovered-bug count is reported for lists containing 41 and 28 bugs with an overlap of nine?','The supplied bug example does not report those list sizes and their resulting posterior count.',['41','28','bugs']),
('unprovided_method_or_platform','Does the supplied material guarantee that list.sort releases the GIL when invoked concurrently in PyPy?','The excerpts do not specify this PyPy implementation or concurrent GIL guarantee.',['pypy','gil']),
('unprovided_method_or_platform','Which CUDA kernel implements the bootstrap resampling procedure in these course excerpts?','The provided bootstrap code does not describe a CUDA implementation.',['cuda','bootstrap']),
('unprovided_method_or_platform','Which Stan adaptation settings are specified for the Weibull censoring model?','No Stan adaptation configuration is specified for that model in the supplied excerpts.',['stan','weibull']),
('unprovided_method_or_platform','What lock-free memory ordering does Counter promise for simultaneous updates from multiple threads?','The Counter excerpt describes its mapping and counts, not a lock-free concurrency contract.',['lock-free','Counter']),
('unprovided_method_or_platform','What atomic multi-key rollback guarantee does the shelve example provide after sudden power loss?','Creating a shelf is shown; no power-loss transaction or atomic multi-key rollback guarantee is stated.',['power loss','rollback']),
('unreported_empirical_measurement','What peak-memory benchmark compares the f-string photo-writing example with its str conversion alternative?','The string conversion examples do not report a memory benchmark for this comparison.',['peak','memory']),
('unreported_empirical_measurement','What effective sample size was measured for an MCMC version of the multivariate penguin classifier?','The excerpt builds a multivariate normal classifier; it reports no MCMC classifier effective-sample-size measurement.',['effective sample size','penguin']),
('unreported_empirical_measurement','What held-out feature-importance confidence intervals are reported for a random-forest model of NSFG birth weights?','No such fitted random forest and held-out feature-importance intervals are reported in the supplied excerpts.',['random-forest','feature']),
('unreported_empirical_measurement','How many Hamiltonian-sampler divergences were observed when fitting the incomplete Weibull observations?','The incomplete-data Weibull passage does not report a Hamiltonian-sampler divergence diagnostic.',['divergences','Weibull']),
('unreported_empirical_measurement','What out-of-sample ROC area is reported for the Challenger logistic-regression example?','The logistic likelihood example does not report this out-of-sample ROC evaluation.',['ROC','Challenger']),
('missing_context_or_limitation','What randomized-trial causal effect of being firstborn on pregnancy length is established in these excerpts?','The observational comparisons do not supply a randomized trial establishing that causal effect.',['randomized','firstborn']),
('missing_context_or_limitation','Which theorem in the train-count excerpts guarantees posterior convergence for every possible prior?','The excerpts discuss particular priors and posteriors, not a theorem with this universal guarantee.',['every possible prior','convergence']),
('missing_context_or_limitation','Which missing-data mechanism was empirically verified before the censored Weibull observations were combined?','Censoring and incomplete observations are discussed; no empirical verification of a named missing-data mechanism is reported.',['missing-data','verified']),
('missing_context_or_limitation','Which controlled experiment validates independence between the two bug hunters in the capture-recapture example?','The bug example does not report a controlled experiment validating hunter independence.',['controlled experiment','hunters']),
('missing_context_or_limitation','Where do these excerpts prove that Counter operations have deterministic worst-case constant running time for every input?','No such worst-case runtime proof for Counter is given in the supplied excerpts.',['worst-case','Counter']),
]
if __name__=='__main__':
 from pathlib import Path
 import sys,json
 sys.path.insert(0,'scripts');import semantic_evaluation as ev
 contract=json.loads(Path('docs/contracts/semantic-corpus/development-calibration-v1.json').read_bytes());c=ev.load_corpus(Path(contract['corpus']),contract['corpus_sha256'])
 for i,(stratum,query,reason,terms) in enumerate(ROWS,1):
  matches=[x for x in c['chunks'].values() if x['cohort']=='formal' and all(t.lower() in x['quote'].lower() for t in terms)]
  print(i,stratum,'joint literal matches',len(matches))
  for x in matches:print(x['key'],x['quote'].replace('\n',' ')[:1000])
