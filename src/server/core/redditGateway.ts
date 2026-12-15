import { reddit } from '@devvit/web/server';
import { toUtcDate } from '../../shared/dates.ts';
import type { RedditGateway } from './deps.ts';

/** The real Reddit actions, used on the platform. Tests and the local preview script them. */
export const redditGateway: RedditGateway = {
  async submitNightPost({ title, text, postData }) {
    const post = await reddit.submitCustomPost({
      title,
      postData,
      textFallback: { text },
    });
    return { id: post.id };
  },

  async pinPrompt(postId, text) {
    const comment = await reddit.submitComment({
      id: postId,
      text,
      runAs: 'APP',
    });
    // Distinguishing the app's comment also sticks it to the top of the thread.
    await comment.distinguish(true);
    return { id: comment.id };
  },

  async replyAsUser(parentId, text) {
    // Devvit Rules: a shared score is the player's own reply to one pinned prompt.
    const comment = await reddit.submitComment({
      id: parentId,
      text,
      runAs: 'USER',
    });
    return { id: comment.id };
  },

  async subscribeCurrentUser() {
    await reddit.subscribeToCurrentSubreddit();
  },

  async postDate(postId) {
    const post = await reddit.getPostById(postId);
    return toUtcDate(post.createdAt);
  },
};
