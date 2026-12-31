import { QuartzTransformerPlugin } from "../types"
import { Root } from "hast"
import { toString } from "hast-util-to-string"
import { visit } from "unist-util-visit"

// With `dialogue: true` in the frontmatter, paragraphs that are one whole quote get a class
// so each speaker can be styled: "like this" is the narrator, and *"like this"* (fully
// italicized) is the other voice. Everything else is narration.
export const Dialogue: QuartzTransformerPlugin = () => ({
  name: "Dialogue",
  htmlPlugins() {
    return [
      () => (tree: Root, file) => {
        if (file.data.frontmatter?.dialogue !== true) return
        visit(tree, "element", (node) => {
          if (node.tagName !== "p" || !/^["“].*["”]$/s.test(toString(node).trim())) return
          const [first, ...rest] = node.children
          const isVoice = rest.length === 0 && first.type === "element" && first.tagName === "em"
          node.properties.className = ["dialogue", isVoice ? "dialogue-voice" : "dialogue-self"]
        })
      },
    ]
  },
})
