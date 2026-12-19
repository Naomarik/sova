/** A reason as a sentence: closed with a period unless it already ends in one (or in "?"). */
export const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);
