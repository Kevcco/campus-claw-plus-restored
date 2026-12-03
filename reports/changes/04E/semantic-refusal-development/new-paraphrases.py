"""New questions authored after refusal policy selection, before any new rankings."""
ROWS=[
("When a chapter topic remains unclear, what help can a learner request from a virtual assistant?","Ask for an explanation of the unclear topic.",r'virtual assistant.*explanation'),
("In a Fibonacci call graph, what do the frames and the lines between them represent?","Frames represent function calls and connecting lines identify the functions they call.",r'call graph.*frame'),
("What replaces an embedded expression when Python evaluates an f-string?","Its evaluated result is substituted into the resulting string.",r'expression.*evaluated.*replaced'),
("Which exception terminates a function that keeps recursively calling itself without reaching a stopping case?","RecursionError, reporting that the maximum recursion depth has been exceeded.",r'RecursionError'),
("How does the guarded factorial implementation handle a non-integer argument or an argument below zero?","It prints the corresponding error message and returns None.",r'factorial.*not isinstance'),
("How is finding book vocabulary missing from a reference word list framed as a set operation?","Subtract the reference word-list set from the set of words in the book.",r'set subtraction|words.*book.*not in.*list'),
("Why can the generator-based uses_none check avoid scanning every letter of a word?","any stops when it first encounters a True value.",r'any.*stops|stops.*True'),
("What information does a Counter associate with each key, and what restriction applies to its keys?","It maps hashable keys to occurrence counts.",r'Counter.*hashable'),
("Why can Python display a division result with a decimal point even when its value is a whole number?","The division produces a floating-point result rather than an integer.",r'result of the division|floating.point.*division|division.*float'),
("Why use a dictionary instead of a list when looking up a number from a word rather than a word from a numeric position?","A dictionary supports mapping a word key to its associated integer value.",r'look up a word.*corresponding integer|dictionary.*mapping|numbers\[.one.\]'),
("Which property prevents tuple elements from being changed in place, unlike list elements?","Tuples are immutable.",r'tuple.*immutable|immutable.*tuple'),
("How can repeated turtle commands be made available without writing their module prefix each time?","Import the functions from jupyturtle into the current namespace.",r'jupyturtle.*import|from jupyturtle import'),
("What happens before execution when Python detects a program structure that violates its syntax rules?","It immediately reports a syntax error and does not run the program.",r'Syntax error:|syntax error anywhere'),
("Where does a function docstring appear, and what is it meant to explain?","At the beginning of the function; it documents the function interface.",r'docstring.*beginning.*function'),
("What defect in the first add_time attempt motivates handling minute overflow with divmod?","The prototype can produce an invalid time because minute totals are not carried into hours.",r'10:72:00|divmod.*minute|minute.*divmod'),
("What persistent mapping facility does the photo-caption example use to create and update its key-value store?","The shelve module provides a shelf.",r'shelve.*key.value|shelf.*captions'),
("How can the most_frequent_letters exercise arrange sorted letter frequencies in descending order?","Use reversed with sorted, or pass reverse=True to sorted.",r'most_frequent_letters|reverse=True.*sorted'),
("Which special stack frame owns a variable created outside every function?","The topmost __main__ frame.",r'__main__.*frame|frame.*__main__'),
("In the pregnancy-length CDF comparison using the CLT, how are the observed mean difference and its opposite marked?","Vertical dotted lines are drawn at the observed difference and its negative.",r'vertical dotted lines.*observed difference'),
("How is the exponential rate chosen so that the model for event-time differences has the same mean as the data?","Use the reciprocal of the data mean as lam.",r'ExponentialCdf.*1 / m|lam = 1 / m'),
("What preparation makes repeated coin-flip simulation runs produce reproducible random samples?","Seed the random number generator before simulating the flips.",r'Seed the random number generator'),
("Why does the NSFG PMF comparison zoom toward the modal part of the pregnancy-length distribution?","The largest distributional differences lie near the mode.",r'biggest differences.*near the mode'),
("How are sampled female sums converted into means and then combined with sampled male means to form differences?","Divide the female sums by sample size, then subtract female means from male means.",r'sample_sums_female.*sample_diff_means'),
("What average and standard deviation summarize the birth-weight sample before the discussion of erroneous outliers?","About 7.27 pounds on average with a standard deviation of 1.4 pounds.",r'7.27 pounds.*1.4 pounds'),
("Which statistic compares the variability of pregnancy lengths for first babies and other babies?","The absolute difference between the groups' standard deviations.",r'absolute difference.*standard deviations|diff_std'),
("At which end of the birth-weight distribution does the normal model fail to fit well?","The lightest babies, at the low-weight end.",r'normal model.*lightest|lightest.*normal model'),
("How does the percentile helper turn a requested percentile rank into a lookup in an ordered sequence?","It computes an index from the rank and sequence length, rounds it, and returns that indexed value.",r'def percentile\(p, seq\)'),
("How does the electricity column listing distinguish solar generation according to installation scale?","It includes all solar, utility-scale solar, and small-scale solar photovoltaic categories.",r'United States : all solar.*small.scale solar'),
("How do overlapping windows in a moving average reduce fluctuations in a time series?","They average consecutive values across overlapping windows to smooth the series.",r'moving average.*overlapping windows|overlapping windows.*moving average'),
("How are cleaned pound and ounce fields combined into a single birth weight measured in pounds?","Add cleaned pounds to cleaned ounces divided by sixteen.",r'total_weight_clean.*birthwgt_oz_clean / 16'),
("Before jointly analyzing NSFG variables, what initial exploration is recommended for each variable?","Explore variables one at a time, beginning with frequency tables.",r'variables.*one at a time.*frequency tables'),
("What does summing a frequency table's counts tell us about the original data sequence?","It gives the original sequence's total size.",r'sum of the frequencies.*size'),
("How should a persuasive statistical report treat uncertainty and its own limitations?","It should remain honest and explicitly acknowledge uncertainty and limitations.",r'reports honest.*uncertainty and limitations'),
("Which paired NSFG file types are downloaded for the dictionary and compressed pregnancy records?","The .dct dictionary and .dat.gz data files.",r'2002FemPreg.dct.*2002FemPreg.dat.gz'),
("What simplifying choice does the first adaptive-test chooser make about successive question difficulties?","It assigns the same difficulty to every question, returning 500.",r'all questions have the same difficulty'),
("How should a Cdf be queried at a quantity that is absent from its stored index to avoid a KeyError?","Call it with parentheses so it interpolates between quantities.",r'Cdf.*interpolates|interpolates.*quantities'),
("In the chess-rating exercise, does winning probability depend on absolute ratings or their separation?","Only on the difference between the ratings.",r'probability of winning depends only on the difference'),
("Which party-identification responses are grouped together by the democrat indicator in the GSS example?","Strong democrat and Not strong democrat.",r'democrat.*Strong democrat.*Not strong democrat'),
("What caveat accompanies splitting the GSS banker example into male and female respondents?","The dataset uses that binary designation, while future GSS surveys are to add more inclusive gender questions.",r'more inclusive gender questions'),
("For what epidemiological estimation problem does the Anne Chao exercise suggest using several incomplete case lists?","Estimating the prevalence of a disease in a human population.",r'Anne Chao.*prevalence'),
("How are species-specific flipper and culmen PMFs combined in the penguin joint-distribution example?","Apply make_joint to the two PMFs for each species and store the resulting joint distribution.",r'joint_map\[species\] = make_joint'),
("In the overlapping bug-discovery lists, what does k00 denote and which cells make up the number already observed?","k00 is the undiscovered count; observed bugs are k01+k10+k11.",r'k00.*undiscovered|num_seen = k01 \+ k10 \+ k11'),
("How is the collection of candidate goal-count PMFs prepared for the rematch prediction?","Create a Poisson PMF for each rate lam in the prior's quantities.",r'pmf_seq = \[make_poisson_pmf'),
("For complete Weibull observations, which distribution function supplies the likelihood used by update_weibull?","The Weibull PDF.",r'complete data.*update_weibull.*PDF'),
("For each logistic slope and intercept pair, how are the observation-level binomial likelihoods combined?","Compute probabilities with expit, evaluate binomial PMFs, and multiply them with likes.prod().",r'likelihood\[slope, inter\] = likes.prod'),
("What size and visualization issues can arise when subtracting two discrete PMFs to form a distribution of differences?","The result can approach the product of their sizes, and its plotted PMF can be noisy.",r'size of the result.*product.*noisy'),
("How can expected game-show gain be calculated when the actual price is unknown but a posterior over prices is available?","Average gains over posterior prices and their probabilities for the proposed bid.",r'averaging over the prices and probabilities.*expected gain'),
("How can a Pmf return probabilities for several outcomes at once, and what kinds of quantities may its index hold?","Call it with a sequence; quantities can be strings, numbers, or other Pandas Series index values.",r'sequence of quantities.*sequence of probabilities.*Pmf'),
("How are the uniform and power-law train-count priors given matching evidence before their posteriors are compared?","Call update_train on each prior using the same dataset containing the observed train number.",r'update_train\(uniform, dataset\).*update_train\(power, dataset\)'),
("How does make_multinorm_map derive a multivariate normal model for each penguin species?","Group the features by species, compute each group's mean and covariance, and construct a multivariate_normal object.",r'def make_multinorm_map'),
]

if __name__=='__main__':
 from pathlib import Path
 import sys,json,re
 sys.path.insert(0,'scripts');import semantic_evaluation as ev
 contract=json.loads(Path('docs/contracts/semantic-corpus/development-calibration-v1.json').read_bytes());corpus=ev.load_corpus(Path(contract['corpus']),contract['corpus_sha256'])
 selected=json.loads(Path('output/semantic-refusal-development/new-paraphrase-candidates.json').read_bytes());assert len(ROWS)==len(selected)==50
 annotations=[]
 for i,((query,answer,pattern),source) in enumerate(zip(ROWS,selected,strict=True),1):
  matches=[c for c in corpus['chunks'].values() if c['cohort']=='formal' and re.search(pattern,c['quote'],re.I|re.S)]
  keys={c['key'] for c in matches};keys.add(source['key'])
  annotations.append(dict(id='fresh-p'+str(i).zfill(2),kind='paraphrase',query=query,answer_summary=answer,selected=source['key'],candidate_relevant=sorted(keys)))
  for key in sorted(keys):
   if key!=source['key']:print(str(i)+' '+key+' '+corpus['chunks'][key]['quote'].replace('\n',' ')[:1000])
 Path('output/semantic-refusal-development/new-paraphrase-annotation-candidates.json').write_bytes((json.dumps(annotations,ensure_ascii=False,indent=2)+'\n').encode())
