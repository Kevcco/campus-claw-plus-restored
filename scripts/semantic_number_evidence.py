"""Frozen refusal-policy numeric normalization; no file, gold or model IO."""
from fractions import Fraction
import re

TOKENS=re.compile(r'[a-z]+|(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?(?:/[0-9]+)?|%|-')
CARD={w:i for i,w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split())}
CARD.update(dict(twenty=20,thirty=30,forty=40,fifty=50,sixty=60,seventy=70,eighty=80,ninety=90))
FRACTIONS=dict(half=2,halves=2,third=3,thirds=3,fourth=4,fourths=4,fifth=5,fifths=5,sixth=6,sixths=6,tenth=10,tenths=10)
def identifier(char):return char in 'abcdefghijklmnopqrstuvwxyz0123456789_'
def canonical(value):return str(value.numerator) if value.denominator==1 else str(value)
def numbers(text):
    text=text.lower();positions=list(TOKENS.finditer(text));out=set();i=0
    while i<len(positions):
        token=positions[i];word=token[0]
        if token.start()>0 and identifier(text[token.start()-1]) or token.end()<len(text) and identifier(text[token.end()]):i+=1;continue
        value=None
        if word in ('half','halves'):value=Fraction(1,2)
        elif word in CARD:
            integer=CARD[word];value=Fraction(integer);n=i+1
            if n<len(positions) and positions[n][0]=='-':n+=1
            if n<len(positions):
                suffix=positions[n][0];adjacent=not text[token.end():positions[n].start()].strip(' \t\r\n-')
                if suffix in FRACTIONS and adjacent:value/=FRACTIONS[suffix];i=n
                elif suffix in CARD and integer>=20 and integer%10==0 and 0<CARD[suffix]<10 and adjacent:value=Fraction(integer+CARD[suffix]);i=n
        elif word not in ('-','%') and (word[0].isdigit() or word[0]=='.'):
            try:
                if 'e' in word and abs(int(word.split('e')[1]))>1000:raise ValueError('exponent allocation bound')
                value=Fraction(word)
            except (ValueError,ZeroDivisionError):out.add('literal:'+word);i+=1;continue
            if token.start()>0 and text[token.start()-1]=='-' and (token.start()==1 or not identifier(text[token.start()-2]) and text[token.start()-2]!='.'):value=-value
        else:i+=1;continue
        n=i+1
        if n<len(positions) and positions[n][0] in ('percent','%') and not text[positions[i].end():positions[n].start()].strip():value/=100;i=n
        out.add(canonical(value));i+=1
    return out
