import { MyComposition } from "./Composition";
import { SixSignaturesCompositions } from "./v2/SixSignatures";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <MyComposition />
      <SixSignaturesCompositions />
    </>
  );
};
