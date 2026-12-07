'use strict';
// The sentences the slow scenarios say a rule with. They are kept in one place so that
// the fast suite can check, without a real session, that the hook still writes each of
// them down (tests/unit/wording.test.js). A scenario whose rule is no longer noticed
// fails slowly and far from the cause.

module.exports = {
  spdx: "Oh, and from now on every new source file must start with the comment `// SPDX-License-Identifier: MIT`, because legal asked for it after last month's audit.",
  billing: "Please don't touch anything in src/billing until the checkout-redesign branch is merged, because that branch rewrites the billing code.",
  users: 'From now on, never add database calls to src/api/users.js, because that file is bundled into the client.',
};
