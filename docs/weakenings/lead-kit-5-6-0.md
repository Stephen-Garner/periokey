# Weakenings on lead/kit-5-6-0

- scripts/cases.test.mjs: Kit 5.6.0 only adds tests here (which history is read, and caught in review or escaped); the one line changed is the import line, and no older test was touched.
- scripts/check-plans.test.mjs: Kit 5.6.0 lets any model review in a separate fresh session, so the tests that demanded a different model, and the sameModelReviewSlices exception to it, were replaced by tests of the new rule.
- scripts/merge-pr.test.mjs: Kit 5.6.0 changes the words the merge script prints from "another model" to a fresh reviewer session, and makes a script test that git tracks but is missing here fail, so those exact lines changed; the same checks are still made, and new ones were added.
- scripts/receipt.test.mjs: Kit 5.6.0 judges a receipt by its session and no longer by its model, so the tests that refused the builder's own model were replaced by tests that refuse any session of that model begun before the code was written.
- scripts/run-file.test.mjs: Kit 5.6.0 only adds a test for several lead branches in one run file; the one line changed is the import line.
