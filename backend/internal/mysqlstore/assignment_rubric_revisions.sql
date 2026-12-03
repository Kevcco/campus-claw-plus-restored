ALTER TABLE assignment_rubrics
 DROP CHECK ck_grading_rubric_version,
 ADD CONSTRAINT ck_grading_rubric_revision CHECK(rubric_version>=1 AND rubric_version<=9007199254740991);
