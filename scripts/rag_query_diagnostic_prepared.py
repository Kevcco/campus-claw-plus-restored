"""v3 single-use prepared-connection diagnosis. Its existing marker forbids replay."""
import sys
import rag_query_diagnostic_isolated as diagnostic


if __name__ == '__main__':
    if sys.argv[1:] != ['--run-two-new-development-queries']:
        raise SystemExit('Explicit --run-two-new-development-queries required')
    diagnostic.OUT = diagnostic.ROOT/'output/rag-quality-20261201/query-diagnostic-v3'
    diagnostic.PREPARE_SECONDS = 8
    diagnostic.QUERIES = ('学习三角形面积公式时，资料怎样解释底和高必须对应？',
                          '请查找课堂资料中比较百分数与小数相互转换方法的例子。')
    raise SystemExit(diagnostic.main())
