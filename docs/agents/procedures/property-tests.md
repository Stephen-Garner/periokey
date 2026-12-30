# Property Tests

For code that has a rule and many possible inputs: scoring, scheduling, distance, parsing, sorting, save and load. A property test states the rule and lets a tool try hundreds of inputs. Write a few beside the example tests, not in place of them.

## Which rules to look for

- **Same as the slow way:** the fast code gives the same answer as a plain version written in the test.
- **There and back:** save then load gives the same thing.
- **Doing it twice changes nothing more:** cleaning a cleaned text returns it unchanged.
- **A known change has a known effect** (useful when the right answer is hard to work out): a better answer never brings a card back sooner; swapping the two words never changes their distance.

## How

1. Check that the project may add a package. In TypeScript and JavaScript use `fast-check`, as a development package. It works with `node --test`, Jest, and Vitest.
2. Keep inputs small and close to the edges: short lists, few letters, repeats, empty, accents, emoji.
3. Set `numRuns` (500 is a good start) and a fixed `seed`, so the test gives the same result every time. While you work, also run it once with no seed and a high `numRuns`.
4. Prove the test works: break the code on purpose, see it fail, and undo that.
5. When it finds a bug, add the small example it prints as an ordinary test too.

```js
import * as fc from 'fast-check';
const word = fc.array(fc.constantFrom('a', 'b', 'ñ', '😀'), { maxLength: 7 });
test('order does not matter', () => fc.assert(
  fc.property(word, word, (a, b) => assert.equal(distance(a, b), distance(b, a))),
  { numRuns: 500, seed: 1 },
));
```

A rule copied from the code proves nothing: take it from the plan or the spec.
