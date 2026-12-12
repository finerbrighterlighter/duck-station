/**
 * Settings › Contacts logic (screens/Settings/contacts.ts) and the vCard photo cropper
 * (Cropper.tsx): the form round trip, errors, warnings, pick order, and the keyboard moves.
 */
import { cleanup, fireEvent, render } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { cropBox, type Crop } from "@site/lib/crop";
import { contactData, contactErrors, contactForm, contactWarnings, dropMissing, entryText, withPick } from "../src/screens/Settings/contacts";
import { Cropper, cropKey } from "../src/screens/Settings/Cropper";

afterEach(cleanup);

const DATA = {
  homepage: { career_profile: { title: "C" } },
  identity: { name: "Htun Teza", photo: "/general/profile.webp" },
  contacts: [
    { id: "em1", kind: "email", label: "Work", value: "a@b.th" },
    { id: "ad1", kind: "address", label: "Work", value: "1\n2\n3\n4\n5\n6\n7" },
    { id: "ln1", kind: "link", label: "ORCID", value: "0000-0002-1076-9513" },
  ],
  picks: { cv_full: { email: "em1", phone: "", links: ["ln1"] }, cv_short: { email: "", phone: "", links: [] }, about: { email: "gone", phone: "", links: [] }, vcard: ["em1", "ad1"], tile: [] },
};

describe("contacts form", () => {
  test("round trip keeps the other keys and trims", () => {
    const f = contactForm(DATA);
    f.identity.name = " Htun Teza ";
    f.contacts[0].value = " x@y.no ";
    const out = contactData(f, DATA);
    expect(out.homepage).toEqual(DATA.homepage);
    expect(out.identity.name).toBe("Htun Teza");
    expect(out.contacts[0]).toEqual({ id: "em1", kind: "email", label: "Work", value: "x@y.no" });
    expect(out.picks.vcard).toEqual(["em1", "ad1"]);
    expect("vcard_photo_crop" in out.picks).toBe(false);
    f.picks.vcard_photo_crop = { x: 0.1, y: 0, size: 0.5 };
    expect(contactData(f, DATA).picks.vcard_photo_crop).toEqual({ x: 0.1, y: 0, size: 0.5 });
  });

  test("errors: bad email, phone without digits, link without https", () => {
    const f = contactForm(DATA);
    f.contacts[0].value = "nope";
    f.contacts.push({ id: "p", kind: "phone", label: "", value: "call me" }, { id: "l", kind: "link", label: "", value: "x.no", href: "ftp://x" });
    expect(Object.keys(contactErrors(f))).toEqual(["contacts.0.value", "contacts.3.value", "contacts.4.href"]);
  });

  test("warnings: a pick of a removed entry, a vCard photo not in Media; Remove missing picks", () => {
    const f = contactForm(DATA);
    expect(contactWarnings(f, ["/general/profile.webp"])).toEqual(["About page, email: the picked entry is not in the list. The site skips it."]);
    expect(contactWarnings({ ...f, picks: { ...f.picks, vcard_photo: "/docs/home/x.webp" } }, ["/general/profile.webp"])[1])
      .toBe("vCard photo: /docs/home/x.webp is not in Media. The vCard has no photo.");
    expect(contactWarnings(dropMissing(f), ["/general/profile.webp"])).toEqual([]);
  });

  test("picks follow the list order", () => {
    expect(withPick(["c"], "a", true, ["a", "b", "c"])).toEqual(["a", "c"]);
    expect(withPick(["a", "c"], "a", false, ["a", "b", "c"])).toEqual(["c"]);
    expect(entryText(contactForm(DATA).contacts[1])).toBe("Work: 1, 2, 3, 4, 5 6, 7"); // the parts joined: city and postcode share a part
  });
});

describe("cropper", () => {
  test("keys: arrows move, Shift moves further, plus and minus resize, other keys do nothing", () => {
    const small = cropKey(null, 400, 300, "-")!;
    expect(cropBox(small, 400, 300)).toEqual({ left: 58, top: 8, side: 285 });
    expect(cropBox(cropKey(small, 400, 300, "ArrowLeft")!, 400, 300).left).toBe(52);
    expect(cropBox(cropKey(small, 400, 300, "ArrowLeft", true)!, 400, 300).left).toBe(28);
    expect(cropBox(cropKey(small, 400, 300, "ArrowDown")!, 400, 300).top).toBe(14);
    expect(cropBox(cropKey(small, 400, 300, "+")!, 400, 300).side).toBe(300);
    expect(cropKey(small, 400, 300, "a")).toBeNull();
  });

  test("the component: arrow keys on the crop area change the saved crop; Reset clears it", () => {
    let last: Crop | null | undefined;
    function Host() {
      const [c, setC] = useState<Crop | null>(null);
      return <Cropper src="data:image/png;base64,x" crop={c} onChange={(v) => { last = v; setC(v); }} />;
    }
    const { container, getByRole } = render(<Host />);
    const img = container.querySelector("img")!;
    Object.defineProperty(img, "naturalWidth", { value: 400 });
    Object.defineProperty(img, "naturalHeight", { value: 300 });
    fireEvent.load(img);
    const area = getByRole("group", { name: "Crop area" });
    fireEvent.keyDown(area, { key: "-" });
    fireEvent.keyDown(area, { key: "ArrowRight" });
    expect(cropBox(last!, 400, 300)).toEqual({ left: 64, top: 8, side: 285 });
    expect((container.querySelector("#crop-size") as HTMLInputElement).value).toBe("95");
    fireEvent.click(getByRole("button", { name: "Reset" }));
    expect(last).toBeNull();
  });
});
