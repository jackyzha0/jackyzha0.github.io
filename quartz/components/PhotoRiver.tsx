import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { joinSegments, pathToRoot, slugifyFilePath } from "../util/path"
import style from "./styles/photoRiver.scss"
// @ts-ignore
import script from "./scripts/photoRiver.inline"

const IMAGE = /\.(jpe?g|png|webp|avif)$/i

// Opt in per page with `photoRiver: <folder under content/>` in the frontmatter.
// Only ships a list of paths; photoRiver.inline builds the images as they're needed.
const PhotoRiver: QuartzComponent = ({ ctx, fileData }: QuartzComponentProps) => {
  const folder = fileData.frontmatter?.photoRiver
  if (typeof folder !== "string") return null

  const prefix = folder.replace(/^\/+|\/+$/g, "") + "/"
  const photos = ctx.allFiles
    .filter((fp) => fp.startsWith(prefix) && IMAGE.test(fp))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((fp) => joinSegments(pathToRoot(fileData.slug!), slugifyFilePath(fp)))
  if (photos.length === 0) return null

  return <div hidden data-photo-river={JSON.stringify(photos)}></div>
}

PhotoRiver.css = style
PhotoRiver.afterDOMLoaded = script

export default (() => PhotoRiver) satisfies QuartzComponentConstructor
