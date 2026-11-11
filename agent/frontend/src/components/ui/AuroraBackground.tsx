// 인증 화면과 대시보드에서 같은 오로라 레이어 사용
export default function AuroraBackground() {
  return (
    <div className="ui-aurora" aria-hidden="true">
      <span className="ui-aurora__glow" />
      <span className="ui-aurora__ribbon ui-aurora__ribbon--one" />
      <span className="ui-aurora__ribbon ui-aurora__ribbon--two" />
      <span className="ui-aurora__orb ui-aurora__orb--one" />
      <span className="ui-aurora__orb ui-aurora__orb--two" />
      <span className="ui-aurora__orb ui-aurora__orb--three" />
    </div>
  );
}
